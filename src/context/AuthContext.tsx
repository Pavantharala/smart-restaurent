// SMART CAFE - LOCAL DEVELOPMENT AUTHENTICATION
// Firebase authentication is paused temporarily.
// This is NOT production authentication.

import {
  createContext,
  useContext,
  useState,
  type ReactNode,
} from "react";

export type UserRole = "admin" | "staff" | null;

interface LocalUser {
  email: string;
  role: "admin" | "staff";
}

interface AuthContextType {
  user: LocalUser | null;
  role: UserRole;
  active: boolean;
  loading: boolean;
  loginLocal: (role: "admin" | "staff") => void;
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
        email: parsed.email,
        role: parsed.role,
      };
    }
  } catch {
    // Continue without a saved local account.
  }

  return null;
}

export function AuthProvider({
  children,
}: {
  children: ReactNode;
}) {
  const [user, setUser] = useState<LocalUser | null>(
    readLocalUser,
  );

  const [role, setRole] = useState<UserRole>(
    user?.role ?? null,
  );

  const [active, setActive] = useState(Boolean(user));
  const loading = false;

  function loginLocal(nextRole: "admin" | "staff") {
    // Never enable this bypass outside Vite development mode.
    if (!import.meta.env.DEV) return;

    const localUser: LocalUser = {
      email:
        nextRole === "admin"
          ? "local-admin@smartcafe.test"
          : "local-staff@smartcafe.test",
      role: nextRole,
    };

    setUser(localUser);
    setRole(nextRole);
    setActive(true);

    try {
      sessionStorage.setItem(
        STORAGE_KEY,
        JSON.stringify(localUser),
      );
    } catch {
      // The current session can still work without storage.
    }
  }

  async function logout(): Promise<void> {
    setUser(null);
    setRole(null);
    setActive(false);

    try {
      sessionStorage.removeItem(STORAGE_KEY);
    } catch {
      // Ignore unavailable browser storage.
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