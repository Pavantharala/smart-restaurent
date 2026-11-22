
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
  deleteDoc,
  doc,
  getDoc,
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

test("Admin cannot replace or delete the official winner", async () => {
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

  await assertFails(
    updateDoc(doc(adminDb, "luckyDrawWinners", "current"), {
      orderId: "SC9999",
    }),
  );

  await assertFails(
    deleteDoc(doc(adminDb, "luckyDrawWinners", "current")),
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