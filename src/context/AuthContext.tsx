// SMART CAFE - FIREBASE AUTHENTICATION
// Production login uses Firebase Authentication.
// Staff/admin permissions are verified through Firestore.
// Local development access is available only in Vite DEV mode.

import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";

import {
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signOut,
} from "firebase/auth";

import {
  doc,
  getDoc,
} from "firebase/firestore";

import { auth, db } from "../firebase";

export type UserRole = "admin" | "staff" | null;

interface AuthUser {
  uid: string;
  email: string;
}

interface LocalUser extends AuthUser {
  role: "admin" | "staff";
}

interface AuthContextType {
  user: AuthUser | null;
  role: UserRole;
  active: boolean;
  loading: boolean;
  loginLocal: (role: "admin" | "staff") => void;
  loginWithEmailPassword: (
    email: string,
    password: string,
  ) => Promise<UserRole>;
  logout: () => Promise<void>;
}

const AuthContext =
  createContext<AuthContextType | undefined>(undefined);

const STORAGE_KEY = "smart-cafe-local-dev-user";

// Read a previously selected local development account.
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
      (parsed.role === "admin" || parsed.role === "staff")
    ) {
      return {
        uid: `local-${parsed.role}`,
        email: parsed.email,
        role: parsed.role,
      };
    }
  } catch {
    // Continue without a saved local account.
  }

  return null;
}

// Read the user's role from their own Firestore document.
async function getUserRole(uid: string): Promise<UserRole> {
  const userDocument = await getDoc(doc(db, "users", uid));

  if (!userDocument.exists()) {
    return null;
  }

  const data = userDocument.data();

  if (data.role === "admin" || data.role === "staff") {
    return data.role;
  }

  return null;
}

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

  // Restore Firebase authentication when the application loads.
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(
      auth,
      async (firebaseUser) => {
        // Local development access takes priority in DEV mode.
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

        if (!firebaseUser) {
          setUser(null);
          setRole(null);
          setActive(false);
          setLoading(false);
          return;
        }

        setLoading(true);

        try {
          const verifiedRole = await getUserRole(
            firebaseUser.uid,
          );

          setUser({
            uid: firebaseUser.uid,
            email: firebaseUser.email ?? "",
          });

          setRole(verifiedRole);
          setActive(Boolean(verifiedRole));
        } catch (error) {
          console.error(
            "[Smart Cafe] Role verification failed:",
            error,
          );

          setUser({
            uid: firebaseUser.uid,
            email: firebaseUser.email ?? "",
          });

          setRole(null);
          setActive(false);
        } finally {
          setLoading(false);
        }
      },
    );

    return unsubscribe;
  }, []);

  // Local development login. Never available in production.
  function loginLocal(nextRole: "admin" | "staff") {
    if (!import.meta.env.DEV) return;

    const localUser: LocalUser = {
      uid: `local-${nextRole}`,
      email:
        nextRole === "admin"
          ? "local-admin@smartcafe.test"
          : "local-staff@smartcafe.test",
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
    } catch {
      // Current development session can still work.
    }
  }

  // Production login using Firebase email/password.
  async function loginWithEmailPassword(
    email: string,
    password: string,
  ): Promise<UserRole> {
    setLoading(true);

    try {
      // Remove any previous local development session.
      try {
        sessionStorage.removeItem(STORAGE_KEY);
      } catch {
        // Continue with Firebase authentication.
      }

      const credential = await signInWithEmailAndPassword(
        auth,
        email.trim(),
        password,
      );

      // Verify that this account has an authorized role.
      const verifiedRole = await getUserRole(
        credential.user.uid,
      );

      if (!verifiedRole) {
        await signOut(auth);

        throw new Error(
          "This account has no authorized staff or admin role. Contact the project administrator.",
        );
      }

      setUser({
        uid: credential.user.uid,
        email: credential.user.email ?? "",
      });

      setRole(verifiedRole);
      setActive(true);

      return verifiedRole;
    } catch (error) {
      setUser(null);
      setRole(null);
      setActive(false);

      throw error;
    } finally {
      setLoading(false);
    }
  }

  // Sign out from Firebase and clear local development access.
  async function logout(): Promise<void> {
    try {
      await signOut(auth);
    } finally {
      setUser(null);
      setRole(null);
      setActive(false);

      try {
        sessionStorage.removeItem(STORAGE_KEY);
      } catch {
        // Ignore unavailable browser storage.
      }
    }
  }

  return (
    <AuthContext.Provider
      value={{
        user,
        role,
        active,
        loading,
        loginLocal,
        loginWithEmailPassword,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);

  if (!context) {
    throw new Error(
      "useAuth must be used inside an AuthProvider.",
    );
  }

  return context;
}