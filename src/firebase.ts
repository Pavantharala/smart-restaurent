
import { initializeApp } from "firebase/app";
import { getAuth } from "firebase/auth";
import { getFirestore } from "firebase/firestore";

// Read Firebase configuration from your existing .env.local file.
const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
};

// Initialize Firebase once for the application.
const app = initializeApp(firebaseConfig);

// Export Authentication and Firestore for use in other files.
export const auth = getAuth(app);
export const db = getFirestore(app);

export default app;

console.log("[Smart Cafe] Firebase project:", app.options.projectId);
console.log("[Smart Cafe] Firestore database:", db.app.options.projectId);