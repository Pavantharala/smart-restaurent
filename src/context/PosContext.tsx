import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";

import { db } from "../firebase";
import { useAuth } from "./AuthContext";
import {
  createPosTransactionInFirestore,
  subscribeToPosTransactions,
} from "../services/posFirestore";
import type {
  CreatePosTransactionInput,
  PosTransaction,
} from "../types/Pos";

interface PosContextValue {
  posTransactions: PosTransaction[];
  isLoading: boolean;
  createPosSale: (
    input: CreatePosTransactionInput,
  ) => Promise<PosTransaction>;
}

const PosContext = createContext<PosContextValue | undefined>(undefined);

export function PosProvider({ children }: { children: ReactNode }) {
  const { user, role } = useAuth();
  const isStaffOrAdmin = role === "admin" || role === "staff";

  const [posTransactions, setPosTransactions] = useState<PosTransaction[]>([]);
  const [isLoading, setIsLoading] = useState(false);

  useEffect(() => {
    if (!isStaffOrAdmin || !user) {
      return;
    }

    const unsubscribe = subscribeToPosTransactions(
      (transactions) => {
        setPosTransactions(transactions);
        setIsLoading(false);
      },
      () => {
        setIsLoading(false);
      },
      db,
    );

    return unsubscribe;
  }, [isStaffOrAdmin, user]);

  const createPosSale = useCallback(
    async (input: CreatePosTransactionInput) => {
      if (!user || !isStaffOrAdmin) {
        throw new Error("Only signed-in Staff or Admin accounts can process counter billing.");
      }

      return createPosTransactionInFirestore(
        input,
        {
          uid: user.uid,
          email: user.email ?? undefined,
          role: role === "admin" ? "admin" : "staff",
        },
        db,
      );
    },
    [user, role, isStaffOrAdmin],
  );

  return (
    <PosContext.Provider
      value={{
        posTransactions: isStaffOrAdmin ? posTransactions : [],
        isLoading,
        createPosSale,
      }}
    >
      {children}
    </PosContext.Provider>
  );
}

export function usePos() {
  const context = useContext(PosContext);
  if (!context) {
    throw new Error("usePos must be used inside a PosProvider");
  }
  return context;
}
