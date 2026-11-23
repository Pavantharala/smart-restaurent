
import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";

import {
  onAuthStateChanged,
  signInAnonymously,
  signInWithEmailAndPassword,
  signOut,
} from "firebase/auth";

import {
  doc,
  getDoc,
} from "firebase/firestore";

import { auth, db } from "../firebase";

// =========================================================
// SMART CAFE - FIREBASE AUTHENTICATION
// =========================================================

export type UserRole = "admin" | "staff" | "kitchen" | null;

interface AuthUser {
  uid: string;
  email: string;
}

interface LocalUser extends AuthUser {
  role: "admin" | "staff" | "kitchen";
}

interface AuthContextType {
  user: AuthUser | null;
  role: UserRole;
  active: boolean;
  loading: boolean;

  loginLocal: (role: "admin" | "staff" | "kitchen") => void;

  loginWithEmailPassword: (
    email: string,
    password: string,
  ) => Promise<UserRole>;

  continueAsGuest: () => Promise<string>;

  logout: () => Promise<void>;
}

const AuthContext =
  createContext<AuthContextType | undefined>(undefined);

const STORAGE_KEY = "smart-cafe-local-dev-user";

// =========================================================
// LOCAL DEVELOPMENT USER
// =========================================================

function readLocalUser(): LocalUser | null {
  if (!import.meta.env.DEV) return null;

  try {
    const saved = sessionStorage.getItem(STORAGE_KEY);

    if (!saved) return null;

    const parsed: unknown = JSON.parse(saved);

    if (
      typeof parsed === "object" &&
      parsed !== null &&
      "email" in parsed &&
      "role" in parsed &&
      typeof parsed.email === "string" &&
      (
        parsed.role === "admin" ||
        parsed.role === "staff" ||
        parsed.role === "kitchen"
      )
    ) {
      return {
        uid: `local-${parsed.role}`,
        email: parsed.email,
        role: parsed.role,
      };
    }
  } catch (error) {
    console.error(
      "[Smart Cafe] Local session restoration failed:",
      error,
    );
  }

  return null;
}

// =========================================================
// FIRESTORE ROLE VERIFICATION
// =========================================================

async function getUserRole(
  uid: string,
): Promise<UserRole> {
  const userDocument = await getDoc(
    doc(db, "users", uid),
  );

  if (!userDocument.exists()) {
    return null;
  }

  const data = userDocument.data();
  // Explicitly deactivated accounts cannot access staff pages.
  if (data.active === false) {
    return null;
  }

  if (
  data.role === "admin" ||
  data.role === "staff" ||
  data.role === "kitchen"
  ) {
  return data.role;
}

  return null;
}

// =========================================================
// AUTH PROVIDER
// =========================================================

export function AuthProvider({
  children,
}: {
  children: ReactNode;
}) {
  const [initialLocalUser] = useState(readLocalUser);

  const [user, setUser] = useState<AuthUser | null>(
    initialLocalUser
      ? {
          uid: initialLocalUser.uid,
          email: initialLocalUser.email,
        }
      : null,
  );

  const [role, setRole] = useState<UserRole>(
    initialLocalUser?.role ?? null,
  );

  const [active, setActive] = useState(
    Boolean(initialLocalUser),
  );

  const [loading, setLoading] = useState(
    !initialLocalUser,
  );

  // Each new authentication event invalidates older role lookups.
  const authRequestRef = useRef(0);

  // Prevent simultaneous guest requests from creating separate Firebase accounts.
const guestSignInPromiseRef = useRef<Promise<string> | null>(null);
  // =======================================================
  // RESTORE AND MONITOR FIREBASE AUTHENTICATION
  // =======================================================

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(

      auth,
      async (firebaseUser) => {

  const requestId = ++authRequestRef.current;
        // Local development login takes priority in DEV mode.
        const localUser = readLocalUser();

        if (localUser) {
          setUser({
            uid: localUser.uid,
            email: localUser.email,
          });

          setRole(localUser.role);
          setActive(true);
          setLoading(false);

          return;
        }

        // No Firebase account is currently authenticated.
        if (!firebaseUser) {
          setUser(null);
          setRole(null);
          setActive(false);
          setLoading(false);

          return;
        }

        // Do not grant access until Firestore role verification.
        setUser({
          uid: firebaseUser.uid,
          email: firebaseUser.email ?? "",
        });

        setRole(null);
        setActive(false);
        setLoading(true);

        try {
          const verifiedRole = await getUserRole(
            firebaseUser.uid,
          );

          // Ignore results from outdated authentication events.
          if (requestId !== authRequestRef.current) {
            return;
          }

          setRole(verifiedRole);
          setActive(Boolean(verifiedRole));
        } catch (error) {
          if (requestId !== authRequestRef.current) {
            return;
          }

          console.error(
            "[Smart Cafe] Role verification failed:",
            error,
          );

          setRole(null);
          setActive(false);
        } finally {
          if (requestId === authRequestRef.current) {
            setLoading(false);
          }
        }
      },
    );


    return () => {
      // Invalidate outstanding asynchronous role checks.
      authRequestRef.current += 1;
      unsubscribe();
    };
  }, []);


  // =======================================================
  // LOCAL DEVELOPMENT LOGIN
  // =======================================================

  function loginLocal(
  nextRole: "admin" | "staff" | "kitchen",
  ): void {
    if (!import.meta.env.DEV) return;

    authRequestRef.current += 1;

    const localUser: LocalUser = {
      uid: `local-${nextRole}`,
      email:
  nextRole === "admin"
    ? "local-admin@smartcafe.test"
    : nextRole === "staff"
      ? "local-staff@smartcafe.test"
      : "local-kitchen@smartcafe.test",
      role: nextRole,
    };

    setUser({
      uid: localUser.uid,
      email: localUser.email,
    });

    setRole(nextRole);
    setActive(true);
    setLoading(false);

    try {
      sessionStorage.setItem(
        STORAGE_KEY,
        JSON.stringify(localUser),
      );
    } catch (error) {
      console.error(
        "[Smart Cafe] Could not save local development session:",
        error,
      );
    }
  }

  // =======================================================
  // FIREBASE EMAIL/PASSWORD LOGIN
  // =======================================================

  async function loginWithEmailPassword(
    email: string,
    password: string,
  ): Promise<UserRole> {
    authRequestRef.current += 1;

    setLoading(true);
    setUser(null);
    setRole(null);
    setActive(false);

    let attemptedUid: string | null = null;

    try {
      // Remove any previous local development session.
      try {
        sessionStorage.removeItem(STORAGE_KEY);
      } catch (error) {
        console.error(
          "[Smart Cafe] Could not clear local development session:",
          error,
        );
      }

      const credential = await signInWithEmailAndPassword(
        auth,
        email.trim(),
        password,
      );

      attemptedUid = credential.user.uid;

      // Verify the account's role in Firestore.
      const verifiedRole = await getUserRole(
        attemptedUid,
      );

      // Ignore this login result if another account has
      // become authenticated while role verification ran.
      if (auth.currentUser?.uid !== attemptedUid) {
        return null;
      }

      if (!verifiedRole) {
        await signOut(auth);

        throw new Error(
          "This account has no authorized staff or admin role. Contact the project administrator.",
        );
      }

      setUser({
        uid: attemptedUid,
        email: credential.user.email ?? "",
      });

      setRole(verifiedRole);
      setActive(true);

      return verifiedRole;
    } catch (error) {
      // Do not let an older failed login clear a newer account.
      if (
        !attemptedUid ||
        auth.currentUser?.uid === attemptedUid ||
        auth.currentUser === null
      ) {
        if (
          !attemptedUid ||
          auth.currentUser === null ||
          auth.currentUser.uid === attemptedUid
        ) {
          setUser(null);
          setRole(null);
          setActive(false);
        }
      }

      throw error;
    } finally {
      // The Firebase listener also manages loading state.
      // Avoid changing state for a different authenticated account.
      if (
        !attemptedUid ||
        auth.currentUser?.uid === attemptedUid ||
        auth.currentUser === null
      ) {
        setLoading(false);
      }
    }
  }

  // =======================================================
  // GUEST AUTHENTICATION
  // =======================================================

  async function continueAsGuest(): Promise<string> {
  // Do not replace a local development admin/staff session.
  if (readLocalUser()) {
    throw new Error(
      "A local development account is already active.",
    );
  }

  // Reuse an ongoing guest sign-in request.
  if (guestSignInPromiseRef.current) {
    return guestSignInPromiseRef.current;
  }

  // Wait until Firebase has restored its saved authentication session.
  await auth.authStateReady();

  // Another request may have started while Firebase was initializing.
  if (guestSignInPromiseRef.current) {
    return guestSignInPromiseRef.current;
  }

  // Reuse the existing anonymous guest session.
  const currentUser = auth.currentUser;

  if (currentUser?.isAnonymous) {
    return currentUser.uid;
  }

  // Never replace an existing staff/admin/customer account.
  if (currentUser) {
    throw new Error(
      "Please sign out of the existing account before continuing as a guest.",
    );
  }

  // Start one shared Firebase guest sign-in request.
  const signInPromise = (async (): Promise<string> => {
    setLoading(true);

    try {
      const credential = await signInAnonymously(auth);

      console.log(
        "[Smart Cafe] Guest session created:",
        credential.user.uid,
      );

      return credential.user.uid;
    } catch (error) {
      console.error(
        "[Smart Cafe] Guest authentication failed:",
        error,
      );

      if (auth.currentUser === null) {
        setLoading(false);
      }

      throw error;
    }
  })();

  guestSignInPromiseRef.current = signInPromise;

  try {
    return await signInPromise;
  } finally {
    // Clear only the request that this function started.
    if (guestSignInPromiseRef.current === signInPromise) {
      guestSignInPromiseRef.current = null;
    }
  }
}

  // =======================================================
  // LOGOUT
  // =======================================================

  async function logout(): Promise<void> {
    try {
      await signOut(auth);
    } finally {
      // Clear local development access as well.
      try {
        sessionStorage.removeItem(STORAGE_KEY);
      } catch (error) {
        console.error(
          "[Smart Cafe] Could not clear local session:",
          error,
        );
      }

      // Do not clear a newer Firebase login if one started
      // while the logout request was running.
      if (auth.currentUser === null) {
        authRequestRef.current += 1;

        setUser(null);
        setRole(null);
        setActive(false);
        setLoading(false);
      }
    }
  }

  // =======================================================
  // CONTEXT
  // =======================================================

  return (
    <AuthContext.Provider
      value={{
        user,
        role,
        active,
        loading,
        loginLocal,
        loginWithEmailPassword,
        continueAsGuest,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

// =========================================================
// AUTH HOOK
// =========================================================

export function useAuth() {
  const context = useContext(AuthContext);

  if (!context) {
    throw new Error(
      "useAuth must be used inside an AuthProvider.",
    );
  }

  return context;
}
