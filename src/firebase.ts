
import {
  getApps,
  initializeApp,
} from "firebase/app";

import {
  browserLocalPersistence,
  browserSessionPersistence,
  initializeAuth,
  connectAuthEmulator,
} from "firebase/auth";

import {
  getFirestore,
  initializeFirestore,
  connectFirestoreEmulator,
} from "firebase/firestore";

// =========================================================
// ENVIRONMENT
// =========================================================

const useFirebaseEmulator =
  import.meta.env.DEV &&
  import.meta.env.VITE_USE_FIREBASE_EMULATOR === "true";

// =========================================================
// FIREBASE CONFIGURATION
// =========================================================

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: useFirebaseEmulator
    ? "demo-smart-cafe"
    : import.meta.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
};

// =========================================================
// PRIMARY FIREBASE APP
// Admin / Staff / Kitchen
// =========================================================

export const app =
  getApps().find((existingApp) => existingApp.name === "[DEFAULT]") ??
  initializeApp(firebaseConfig);

export const auth = initializeAuth(app, {
  persistence: browserSessionPersistence,
});

function createFirestoreInstance(
  firebaseApp: Parameters<typeof getFirestore>[0],
) {
  try {
    return initializeFirestore(firebaseApp, {
      experimentalAutoDetectLongPolling: true,
    });
  } catch {
    return getFirestore(firebaseApp);
  }
}

export const db = createFirestoreInstance(app);

// =========================================================
// CUSTOMER FIREBASE APP
// Separate anonymous customer authentication
// =========================================================

const CUSTOMER_APP_NAME = "smart-cafe-customer";

export const customerApp =
  getApps().find((existingApp) => existingApp.name === CUSTOMER_APP_NAME) ??
  initializeApp(firebaseConfig, CUSTOMER_APP_NAME);

export const customerAuth = initializeAuth(customerApp, {
  persistence: browserLocalPersistence,
});

export const customerDb = createFirestoreInstance(customerApp);

// =========================================================
// FIREBASE EMULATOR CONNECTION
// =========================================================

if (useFirebaseEmulator) {
  connectAuthEmulator(
    auth,
    "http://127.0.0.1:9099",
    { disableWarnings: true },
  );

  connectAuthEmulator(
    customerAuth,
    "http://127.0.0.1:9099",
    { disableWarnings: true },
  );

  connectFirestoreEmulator(db, "127.0.0.1", 8080);

  connectFirestoreEmulator(customerDb, "127.0.0.1", 8080);

  console.log("[Smart Cafe] Connected to Firebase Emulator.");
} else {
  console.log("[Smart Cafe] Using configured Firebase environment.");
}

// =========================================================
// DEBUG INFORMATION
// =========================================================

console.log("[Smart Cafe] Firebase project:", app.options.projectId);
console.log("[Smart Cafe] Primary Firestore:", db.app.options.projectId);
console.log("[Smart Cafe] Customer Firestore:", customerDb.app.options.projectId);

export default app;
