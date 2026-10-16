
import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";

import {
  onAuthStateChanged,
  signOut,
  type User,
} from "firebase/auth";

import {
  doc,
  getDoc,
} from "firebase/firestore";

import { auth, db } from "../firebase";

// Only recognized application roles are accepted.
export type UserRole = "admin" | "staff" | null;

interface AuthContextType {
  user: User | null;
  role: UserRole;
  active: boolean;
  loading: boolean;
  logout: () => Promise<void>;
}

const AuthContext =
  createContext<AuthContextType | undefined>(undefined);

interface AuthProviderProps {
  children: ReactNode;
}

export function AuthProvider({
  children,
}: AuthProviderProps) {
  const [user, setUser] = useState<User | null>(null);
  const [role, setRole] = useState<UserRole>(null);
  const [active, setActive] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let isMounted = true;

    const unsubscribe = onAuthStateChanged(
      auth,
      async (currentUser) => {
        if (!isMounted) return;

        // Reset permissions while checking the current account.
        setUser(currentUser);
        setRole(null);
        setActive(false);
        setLoading(true);

        console.info(
          "[Smart Cafe Auth] State:",
          currentUser ? "SIGNED IN" : "SIGNED OUT",
        );

        try {
          if (!currentUser) {
            console.info(
              "[Smart Cafe Auth] No signed-in user.",
            );
            return;
          }

          console.info(
            "[Smart Cafe Auth] Email:",
            currentUser.email ?? "No email",
          );

          console.info(
            "[Smart Cafe Auth] Authentication UID:",
            currentUser.uid,
          );

          // This exact path must match the Firestore document ID.
          const userRef = doc(
            db,
            "users",
            currentUser.uid,
          );

          console.info(
            "[Smart Cafe Auth] Lookup path:",
            userRef.path,
          );

          console.info(
            "[Smart Cafe Auth] Firebase project:",
            db.app.options.projectId,
          );

          const userSnapshot = await getDoc(userRef);

          console.log("[Smart Cafe Auth] Document path:", userRef.path);
console.log("[Smart Cafe Auth] Exists:", userSnapshot.exists());

          if (!isMounted) return;

          console.info(
            "[Smart Cafe Auth] Role document exists:",
            userSnapshot.exists(),
          );

          console.info(
            "[Smart Cafe Auth] Snapshot ID:",
            userSnapshot.id,
          );

          if (!userSnapshot.exists()) {
            console.warn(
              "[Smart Cafe Auth] Document not found at:",
              userRef.path,
            );
            return;
          }

          const userData = userSnapshot.data();

          console.info(
            "[Smart Cafe Auth] Role:",
            userData.role,
          );

          console.info(
            "[Smart Cafe Auth] Active:",
            userData.active,
          );

          // Require an explicitly recognized role and Boolean true.
          if (
            userData.active === true &&
            (
              userData.role === "admin" ||
              userData.role === "staff"
            )
          ) {
            setRole(userData.role);
            setActive(true);

            console.info(
              "[Smart Cafe Auth] Role verification succeeded.",
            );
          } else {
            console.warn(
              "[Smart Cafe Auth] Account role or active field is invalid.",
            );
          }
        } catch (error) {
          // Fail closed if Firestore or authentication checks fail.
          console.error(
            "[Smart Cafe Auth] Role verification failed:",
            error,
          );

          if (isMounted) {
            setRole(null);
            setActive(false);
          }
        } finally {
          if (isMounted) {
            setLoading(false);
          }
        }
      },
      (error) => {
        console.error(
          "[Smart Cafe Auth] Authentication listener failed:",
          error,
        );

        if (isMounted) {
          setUser(null);
          setRole(null);
          setActive(false);
          setLoading(false);
        }
      },
    );

    return () => {
      isMounted = false;
      unsubscribe();
    };
  }, []);

  async function logout(): Promise<void> {
    await signOut(auth);
  }

  return (
    <AuthContext.Provider
      value={{
        user,
        role,
        active,
        loading,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);

  if (context === undefined) {
    throw new Error(
      "useAuth must be used inside an AuthProvider.",
    );
  }

  return context;
}
