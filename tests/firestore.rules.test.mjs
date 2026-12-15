
import { readFileSync } from "node:fs";

import {
  after,
  before,
  beforeEach,
  test,
} from "node:test";

import {
  initializeTestEnvironment,
  assertFails,
  assertSucceeds,
} from "@firebase/rules-unit-testing";

import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  serverTimestamp,
  setDoc,
  updateDoc,
} from "firebase/firestore";

// --------------------------------------------------
// FIRESTORE TEST ENVIRONMENT
// --------------------------------------------------

let testEnv;

before(async () => {
  testEnv = await initializeTestEnvironment({
    projectId: "demo-smart-cafe",
    firestore: {
      rules: readFileSync(
        new URL("../firestore.rules", import.meta.url),
        "utf8",
      ),
    },
  });
});

after(async () => {
  await testEnv.cleanup();
});

beforeEach(async () => {
  await testEnv.clearFirestore();
});

// --------------------------------------------------
// TEST DATA HELPERS
// --------------------------------------------------

async function seedLegacyRoom() {
  await testEnv.withSecurityRulesDisabled(async (context) => {
    await setDoc(
      doc(context.firestore(), "gameRooms", "legacy-room"),
      {
        gameId: "ludo",
        hostUid: "old-host",
        status: "waiting",
      },
    );

    await setDoc(
      doc(
        context.firestore(),
        "gameRooms",
        "legacy-room",
        "gameState",
        "initial",
      ),
      {
        currentTurn: 0,
      },
    );
  });
}

const campaignConfig = {
  ticketsPerEntry: 3,
  minimumSubtotal: 100,
  maximumSubtotal: 1000,
  minimumItemPrice: 20,
  maximumItemPrice: 500,
  startDate: "2026-11-01",
  endDate: "2026-12-31",
};

async function seedLuckyDrawData({
  orderId = "SC1001",
  ownerUid = "customer-user",
  subtotal = 125,
} = {}) {
  await testEnv.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();

    await setDoc(doc(db, "settings", "public"), {
      settings: {
        luckyDrawEnabled: true,
      },
    });

    await setDoc(doc(db, "luckyDrawCampaigns", "active"), {
      config: campaignConfig,
      updatedBy: "admin-user",
      updatedAt: new Date(),
    });

    await setDoc(doc(db, "orders", orderId), {
      id: orderId,
      ownerUid,
      type: "dine-in",
      status: "completed",
      paymentStatus: "paid",
      subtotal,
      luckyDrawEligibleSubtotal: subtotal,
    });
  });
}

async function createEntry(db, orderId = "SC1001") {
  await setDoc(doc(db, "luckyDrawEntries", orderId), {
    orderId,
    ownerUid: "customer-user",
    orderType: "dine-in",
    subtotal: 125,
    tickets: 3,
    enteredAt: serverTimestamp(),
  });
}

// --------------------------------------------------
// LEGACY GAMING ROOM SECURITY TESTS
// --------------------------------------------------

test("Legacy gaming rooms cannot be read", async () => {
  await seedLegacyRoom();

  const db = testEnv.authenticatedContext("customer-user").firestore();

  await assertFails(
    getDoc(doc(db, "gameRooms", "legacy-room")),
  );
});

test("Legacy gaming game state cannot be read", async () => {
  await seedLegacyRoom();

  const db = testEnv.authenticatedContext("customer-user").firestore();

  await assertFails(
    getDoc(
      doc(
        db,
        "gameRooms",
        "legacy-room",
        "gameState",
        "initial",
      ),
    ),
  );
});

test("New gaming rooms cannot be created", async () => {
  const db = testEnv.authenticatedContext("customer-user").firestore();

  await assertFails(
    setDoc(doc(db, "gameRooms", "new-room"), {
      gameId: "ludo",
      hostUid: "customer-user",
      status: "waiting",
    }),
  );
});

test("Legacy gaming rooms cannot be updated", async () => {
  await seedLegacyRoom();

  const db = testEnv.authenticatedContext("customer-user").firestore();

  await assertFails(
    updateDoc(doc(db, "gameRooms", "legacy-room"), {
      status: "cancelled",
    }),
  );
});

// --------------------------------------------------
// LUCKY DRAW ENTRY SECURITY TESTS
// --------------------------------------------------

test("Customer can enter their own completed paid order", async () => {
  await seedLuckyDrawData();

  const db = testEnv.authenticatedContext("customer-user").firestore();

  await assertSucceeds(createEntry(db));

  const entry = await getDoc(
    doc(db, "luckyDrawEntries", "SC1001"),
  );

  if (!entry.exists()) {
    throw new Error("Lucky Draw entry was not created.");
  }
});

test("Customer cannot enter another customer's order", async () => {
  await seedLuckyDrawData({
    orderId: "SC2001",
    ownerUid: "another-customer",
  });

  const db = testEnv.authenticatedContext("customer-user").firestore();

  await assertFails(
    setDoc(doc(db, "luckyDrawEntries", "SC2001"), {
      orderId: "SC2001",
      ownerUid: "customer-user",
      orderType: "dine-in",
      subtotal: 125,
      tickets: 3,
      enteredAt: serverTimestamp(),
    }),
  );
});

test("Duplicate Lucky Draw entries cannot be created", async () => {
  await seedLuckyDrawData();

  const db = testEnv.authenticatedContext("customer-user").firestore();

  await assertSucceeds(createEntry(db));

  await assertFails(createEntry(db));
});

test("Customer cannot change an existing Lucky Draw entry", async () => {
  await seedLuckyDrawData();

  const db = testEnv.authenticatedContext("customer-user").firestore();

  await assertSucceeds(createEntry(db));

  await assertFails(
    updateDoc(doc(db, "luckyDrawEntries", "SC1001"), {
      tickets: 999,
    }),
  );
});

test("Customer cannot delete a Lucky Draw entry", async () => {
  await seedLuckyDrawData();

  const db = testEnv.authenticatedContext("customer-user").firestore();

  await assertSucceeds(createEntry(db));

  await assertFails(
    deleteDoc(doc(db, "luckyDrawEntries", "SC1001")),
  );
});

// --------------------------------------------------
// LUCKY DRAW CAMPAIGN SECURITY TESTS
// --------------------------------------------------

test("Customer can read the active Lucky Draw campaign", async () => {
  await seedLuckyDrawData();

  const db = testEnv.authenticatedContext("customer-user").firestore();

  await assertSucceeds(
    getDoc(doc(db, "luckyDrawCampaigns", "active")),
  );
});

test("Customer cannot create or change a Lucky Draw campaign", async () => {
  await seedLuckyDrawData();

  const db = testEnv.authenticatedContext("customer-user").firestore();

  await assertFails(
    setDoc(doc(db, "luckyDrawCampaigns", "active"), {
      config: campaignConfig,
      updatedBy: "customer-user",
      updatedAt: new Date(),
    }),
  );
});

test("Admin can update the active Lucky Draw campaign", async () => {
  await seedLuckyDrawData();

  await testEnv.withSecurityRulesDisabled(async (context) => {
    await setDoc(
      doc(context.firestore(), "users", "admin-user"),
      {
        role: "admin",
        active: true,
      },
    );
  });

  const db = testEnv.authenticatedContext("admin-user").firestore();

  await assertSucceeds(
    setDoc(doc(db, "luckyDrawCampaigns", "active"), {
      config: campaignConfig,
      updatedBy: "admin-user",
      updatedAt: new Date(),
    }),
  );
});
test("Customer cannot submit an incorrect ticket count", async () => {
  await seedLuckyDrawData();

  const db = testEnv.authenticatedContext("customer-user").firestore();

  await assertFails(
    setDoc(doc(db, "luckyDrawEntries", "SC1001"), {
      orderId: "SC1001",
      ownerUid: "customer-user",
      orderType: "dine-in",
      subtotal: 125,
      tickets: 999,
      enteredAt: serverTimestamp(),
    }),
  );
});

test("Customer cannot submit an incorrect eligible subtotal", async () => {
  await seedLuckyDrawData();

  const db = testEnv.authenticatedContext("customer-user").firestore();

  await assertFails(
    setDoc(doc(db, "luckyDrawEntries", "SC1001"), {
      orderId: "SC1001",
      ownerUid: "customer-user",
      orderType: "dine-in",
      subtotal: 999,
      tickets: 3,
      enteredAt: serverTimestamp(),
    }),
  );
});

// --------------------------------------------------
// LUCKY DRAW WINNER SECURITY TESTS
// --------------------------------------------------

test("Customer can read the official Lucky Draw winner", async () => {
  await seedLuckyDrawData();

  const customerDb = testEnv
    .authenticatedContext("customer-user")
    .firestore();

  await assertSucceeds(createEntry(customerDb));

  await testEnv.withSecurityRulesDisabled(async (context) => {
    await setDoc(
      doc(context.firestore(), "users", "admin-user"),
      {
        role: "admin",
        active: true,
      },
    );
  });

  const adminDb = testEnv
    .authenticatedContext("admin-user")
    .firestore();

  await assertSucceeds(
    setDoc(doc(adminDb, "luckyDrawWinners", "current"), {
      orderId: "SC1001",
      drawnAt: serverTimestamp(),
    }),
  );

  await assertSucceeds(
    getDoc(doc(customerDb, "luckyDrawWinners", "current")),
  );
});

test("Customer cannot create the official winner", async () => {
  await seedLuckyDrawData();

  const customerDb = testEnv
    .authenticatedContext("customer-user")
    .firestore();

  await assertSucceeds(createEntry(customerDb));

  await assertFails(
    setDoc(doc(customerDb, "luckyDrawWinners", "current"), {
      orderId: "SC1001",
      drawnAt: serverTimestamp(),
    }),
  );
});

test("Admin can create the official winner once", async () => {
  await seedLuckyDrawData();

  const customerDb = testEnv
    .authenticatedContext("customer-user")
    .firestore();

  await assertSucceeds(createEntry(customerDb));

  await testEnv.withSecurityRulesDisabled(async (context) => {
    await setDoc(
      doc(context.firestore(), "users", "admin-user"),
      {
        role: "admin",
        active: true,
      },
    );
  });

  const adminDb = testEnv
    .authenticatedContext("admin-user")
    .firestore();

  await assertSucceeds(
    setDoc(doc(adminDb, "luckyDrawWinners", "current"), {
      orderId: "SC1001",
      drawnAt: serverTimestamp(),
    }),
  );
});

test("Customer cannot replace or delete official winner; Admin can replace or clear it", async () => {
  await seedLuckyDrawData();

  const customerDb = testEnv
    .authenticatedContext("customer-user")
    .firestore();

  await assertSucceeds(createEntry(customerDb));

  await testEnv.withSecurityRulesDisabled(async (context) => {
    await setDoc(
      doc(context.firestore(), "users", "admin-user"),
      {
        role: "admin",
        active: true,
      },
    );
  });

  const adminDb = testEnv
    .authenticatedContext("admin-user")
    .firestore();

  await assertSucceeds(
    setDoc(doc(adminDb, "luckyDrawWinners", "current"), {
      orderId: "SC1001",
      drawnAt: serverTimestamp(),
    }),
  );

  // Customers cannot tamper with or delete the official winner document.
  await assertFails(
    updateDoc(doc(customerDb, "luckyDrawWinners", "current"), {
      orderId: "SC9999",
    }),
  );

  await assertFails(
    deleteDoc(doc(customerDb, "luckyDrawWinners", "current")),
  );

  // Partial updates without valid serverTimestamp drawnAt are blocked.
  await assertFails(
    updateDoc(doc(adminDb, "luckyDrawWinners", "current"), {
      orderId: "SC9999",
    }),
  );

  // Admin can clear the winner banner when starting a fresh round.
  await assertSucceeds(
    deleteDoc(doc(adminDb, "luckyDrawWinners", "current")),
  );
});

test("Customer can add additional items (Order More) to their own active dine-in order", async () => {
  await testEnv.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), "orders", "ARDD1426-10"), {
      id: "ARDD1426-10",
      ownerUid: "customer-user",
      type: "dine-in",
      status: "confirmed",
      paymentStatus: "pending",
      paymentMethod: "counter",
      subtotal: 100,
      taxAmount: 5,
      totalAmount: 105,
      items: [
        {
          menuItemId: "item-1",
          name: "Filter Coffee",
          unitPrice: 100,
          quantity: 1,
        },
      ],
      additionalItems: [],
      additionalBatches: [],
      createdAt: "2026-12-14T10:00:00.000Z",
      updatedAt: "2026-12-14T10:00:00.000Z",
    });
  });

  const customerDb = testEnv
    .authenticatedContext("customer-user")
    .firestore();

  await assertSucceeds(
    updateDoc(doc(customerDb, "orders", "ARDD1426-10"), {
      items: [
        {
          menuItemId: "item-1",
          name: "Filter Coffee",
          unitPrice: 100,
          quantity: 1,
        },
      ],
      additionalItems: [
        {
          menuItemId: "item-2",
          name: "Masala Bun",
          unitPrice: 129,
          quantity: 1,
        },
      ],
      additionalBatches: [
        {
          id: "BATCH-1",
          items: [
            {
              menuItemId: "item-2",
              name: "Masala Bun",
              unitPrice: 129,
              quantity: 1,
            },
          ],
          status: "confirmed",
          paymentStatus: "pending",
          paymentMethod: "counter",
          subtotal: 129,
          gstRate: 5,
          taxAmount: 6.45,
          totalAmount: 135.45,
        },
      ],
      itemCancellations: [],
      pendingItemActionCount: 0,
      eligibleRefundAmount: 0,
      updatedAt: "2026-12-14T10:05:00.000Z",
    }),
  );
});

test("Admin cannot announce an order without a Lucky Draw entry", async () => {
  await seedLuckyDrawData();

  await testEnv.withSecurityRulesDisabled(async (context) => {
    await setDoc(
      doc(context.firestore(), "users", "admin-user"),
      {
        role: "admin",
        active: true,
      },
    );
  });

  const adminDb = testEnv
    .authenticatedContext("admin-user")
    .firestore();

  await assertFails(
    setDoc(doc(adminDb, "luckyDrawWinners", "current"), {
      orderId: "SC9999",
      drawnAt: serverTimestamp(),
    }),
  );
});

test("Kitchen overall status update can sync items & batches prepStatus", async () => {
  await testEnv.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();

    await setDoc(doc(db, "users", "kitchen-user"), {
      uid: "kitchen-user",
      role: "kitchen",
      disabled: false,
    });

    await setDoc(doc(db, "orders", "ARDD1526-1"), {
      id: "ARDD1526-1",
      ownerUid: "customer-user",
      type: "dine-in",
      status: "confirmed",
      paymentStatus: "pending",
      paymentMethod: "counter",
      subtotal: 438,
      taxAmount: 22,
      totalAmount: 460,
      items: [
        { menuItemId: "i1", name: "Chicken Manchuria", prepStatus: "queued" },
        { menuItemId: "i2", name: "Chicken Nuggets", prepStatus: "queued" },
      ],
      additionalBatches: [],
      updatedAt: "2026-12-15T10:00:00.000Z",
    });
  });

  const kitchenDb = testEnv
    .authenticatedContext("kitchen-user")
    .firestore();

  await assertSucceeds(
    updateDoc(doc(kitchenDb, "orders", "ARDD1526-1"), {
      status: "accepted",
      items: [
        { menuItemId: "i1", name: "Chicken Manchuria", prepStatus: "accepted" },
        { menuItemId: "i2", name: "Chicken Nuggets", prepStatus: "accepted" },
      ],
      updatedAt: "2026-12-15T10:01:00.000Z",
    }),
  );

  // Kitchen cannot tamper with order total or payment status during prep sync
  await assertFails(
    updateDoc(doc(kitchenDb, "orders", "ARDD1526-1"), {
      status: "preparing",
      totalAmount: 1,
      updatedAt: "2026-12-15T10:02:00.000Z",
    }),
  );
});

test("Kitchen individual item prep update can advance overall order status by one valid step", async () => {
  await testEnv.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();

    await setDoc(doc(db, "users", "kitchen-user"), {
      uid: "kitchen-user",
      role: "kitchen",
      disabled: false,
    });

    await setDoc(doc(db, "orders", "ARDD1526-2"), {
      id: "ARDD1526-2",
      ownerUid: "customer-user",
      type: "dine-in",
      status: "accepted",
      paymentStatus: "pending",
      paymentMethod: "counter",
      subtotal: 259,
      taxAmount: 13,
      totalAmount: 272,
      items: [
        { menuItemId: "i1", name: "Chicken Manchuria", prepStatus: "accepted" },
      ],
      additionalBatches: [],
      updatedAt: "2026-12-15T10:00:00.000Z",
    });
  });

  const kitchenDb = testEnv
    .authenticatedContext("kitchen-user")
    .firestore();

  await assertSucceeds(
    updateDoc(doc(kitchenDb, "orders", "ARDD1526-2"), {
      status: "preparing",
      items: [
        { menuItemId: "i1", name: "Chicken Manchuria", prepStatus: "preparing" },
      ],
      updatedAt: "2026-12-15T10:03:00.000Z",
    }),
  );

  // Cannot skip directly from preparing -> served
  await assertFails(
    updateDoc(doc(kitchenDb, "orders", "ARDD1526-2"), {
      status: "served",
      items: [
        { menuItemId: "i1", name: "Chicken Manchuria", prepStatus: "served" },
      ],
      updatedAt: "2026-12-15T10:04:00.000Z",
    }),
  );
});

test("Public orderTrack allows exact get by ID, denies list, and blocks PII writes", async () => {
  await testEnv.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    await setDoc(doc(db, "users", "staff-user"), {
      role: "staff",
      active: true,
    });
    await setDoc(doc(db, "orders", "ARDT1526-9"), {
      id: "ARDT1526-9",
      ownerUid: "customer-user",
      type: "takeaway",
      status: "preparing",
      paymentStatus: "pending",
      paymentMethod: "counter",
      subtotal: 300,
      taxAmount: 15,
      totalAmount: 315,
    });
    await setDoc(doc(db, "orderTrack", "ARDT1526-9"), {
      id: "ARDT1526-9",
      type: "takeaway",
      status: "preparing",
      paymentStatus: "pending",
      paymentMethod: "counter",
      subtotal: 300,
      taxAmount: 15,
      totalAmount: 315,
      itemCount: 2,
      itemsSummary: [{ name: "Brownie", quantity: 2, prepStatus: "preparing" }],
      createdAt: "2026-12-15T10:00:00.000Z",
      updatedAt: "2026-12-15T10:02:00.000Z",
    });
  });

  const anonDb = testEnv.unauthenticatedContext().firestore();
  const otherDb = testEnv.authenticatedContext("other-customer").firestore();
  const staffDb = testEnv.authenticatedContext("staff-user").firestore();

  // Anyone with exact Order ID can view sanitized tracking
  await assertSucceeds(getDoc(doc(anonDb, "orderTrack", "ARDT1526-9")));
  // Listing all orderTrack docs is blocked for non-staff
  await assertFails(getDocs(collection(anonDb, "orderTrack")));
  await assertFails(getDocs(collection(otherDb, "orderTrack")));
  // Unrelated customer cannot forge/overwrite tracking
  await assertFails(
    setDoc(doc(otherDb, "orderTrack", "ARDT1526-9"), {
      id: "ARDT1526-9",
      status: "completed",
    }),
  );
  // Staff can update sanitized tracking, but PII keys are rejected
  await assertSucceeds(
    setDoc(doc(staffDb, "orderTrack", "ARDT1526-9"), {
      id: "ARDT1526-9",
      type: "takeaway",
      status: "ready",
      paymentStatus: "paid",
      paymentMethod: "counter",
      subtotal: 300,
      taxAmount: 15,
      totalAmount: 315,
      itemCount: 2,
      itemsSummary: [{ name: "Brownie", quantity: 2, prepStatus: "ready" }],
      createdAt: "2026-12-15T10:00:00.000Z",
      updatedAt: "2026-12-15T10:05:00.000Z",
    }),
  );
  await assertFails(
    setDoc(doc(staffDb, "orderTrack", "ARDT1526-9"), {
      id: "ARDT1526-9",
      type: "takeaway",
      status: "ready",
      paymentStatus: "paid",
      paymentMethod: "counter",
      subtotal: 300,
      taxAmount: 15,
      totalAmount: 315,
      itemCount: 2,
      itemsSummary: [],
      createdAt: "2026-12-15T10:00:00.000Z",
      updatedAt: "2026-12-15T10:05:00.000Z",
      customerPhone: "9999999999",
    }),
  );
});

test("RBAC enforces Admin-only settings and user role isolation", async () => {
  await testEnv.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    await setDoc(doc(db, "users", "admin-user"), {
      role: "admin",
      active: true,
    });
    await setDoc(doc(db, "users", "staff-user"), {
      role: "staff",
      active: true,
    });
    await setDoc(doc(db, "settings", "public"), {
      settings: { restaurantName: "Aroma Bakery", restaurantOpen: true },
    });
  });

  const customerDb = testEnv.authenticatedContext("cust-1").firestore();
  const staffDb = testEnv.authenticatedContext("staff-user").firestore();
  const adminDb = testEnv.authenticatedContext("admin-user").firestore();

  // Customer & Staff cannot alter restaurant settings
  await assertFails(
    setDoc(doc(customerDb, "settings", "public"), {
      settings: { restaurantName: "Hacked Cafe", restaurantOpen: false },
    }),
  );
  await assertFails(
    setDoc(doc(staffDb, "settings", "public"), {
      settings: { restaurantName: "Staff Override", restaurantOpen: false },
    }),
  );
  // Staff cannot escalate own or create new user role documents
  await assertFails(
    setDoc(doc(staffDb, "users", "staff-user"), {
      role: "admin",
      active: true,
    }),
  );
  await assertFails(
    setDoc(doc(customerDb, "users", "cust-1"), {
      role: "admin",
      active: true,
    }),
  );
  // Admin CAN update public settings and manage another staff account
  await assertSucceeds(
    setDoc(doc(adminDb, "settings", "public"), {
      settings: { restaurantName: "Aroma Bakery", restaurantOpen: true },
      updatedBy: "admin-user",
    }),
  );
  await assertSucceeds(
    setDoc(doc(adminDb, "users", "kitchen-2"), {
      role: "kitchen",
      active: true,
    }),
  );
});

test("Customer can switch a pending counter order to UPI by submitting a valid UTR reference, without marking paid", async () => {
  await testEnv.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    await setDoc(doc(db, "orders", "ARDD1526-4"), {
      id: "ARDD1526-4",
      ownerUid: "cust-upi",
      customer: { name: "Dine Guest" },
      type: "dine-in",
      tableId: "table-1",
      items: [
        {
          menuItemId: "aroma-bakery-muska-bun",
          name: "Muska Bun",
          unitPrice: 50,
          quantity: 2,
          prepStatus: "queued",
        },
      ],
      subtotal: 100,
      taxAmount: 5,
      totalAmount: 105,
      paymentMethod: "counter",
      paymentStatus: "pending",
      status: "confirmed",
      createdAt: "2026-12-15T10:00:00.000Z",
      updatedAt: "2026-12-15T10:00:00.000Z",
    });
  });

  const customerDb = testEnv.authenticatedContext("cust-upi").firestore();
  const orderRef = doc(customerDb, "orders", "ARDD1526-4");

  await assertSucceeds(
    updateDoc(orderRef, {
      paymentMethod: "upi",
      paymentReference: "UTR41234567890",
      paymentVerificationStatus: "submitted-pending-verification",
      paymentSubmittedAt: "2026-12-15T10:05:00.000Z",
      updatedAt: "2026-12-15T10:05:00.000Z",
    }),
  );

  // Customer must still be blocked from marking paymentStatus paid
  await assertFails(
    updateDoc(orderRef, {
      paymentStatus: "paid",
      updatedAt: "2026-12-15T10:06:00.000Z",
    }),
  );
});