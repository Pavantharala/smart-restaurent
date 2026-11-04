
// =========================================================
// SMART CAFE - CUSTOMER IDENTITY CONTEXT
// =========================================================
// PURPOSE:
// Stores the current customer's local profile.
//
// IMPORTANT:
// This is local development profile storage.
// It is NOT secure authentication.
// Real authentication can be integrated later.
// =========================================================

import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";

// =========================================================
// STORAGE
// =========================================================

const CUSTOMER_STORAGE_KEY = "smart-cafe-customer-profile";

// =========================================================
// CUSTOMER TYPES
// =========================================================

export interface CustomerProfile {
  id: string;
  name: string;
  phone?: string;
  email?: string;
  createdAt: string;
  updatedAt: string;
}

export interface SaveCustomerProfileInput {
  name: string;
  phone?: string;
  email?: string;
}

// =========================================================
// CONTEXT TYPE
// =========================================================

interface CustomerContextType {
  profile: CustomerProfile | null;
  isProfileComplete: boolean;

  saveProfile: (
    input: SaveCustomerProfileInput,
  ) => CustomerProfile | null;

  clearProfile: () => void;
}

// =========================================================
// CONTEXT
// =========================================================

const CustomerContext =
  createContext<CustomerContextType | undefined>(undefined);

// =========================================================
// LOAD SAVED CUSTOMER
// =========================================================

function loadCustomerProfile(): CustomerProfile | null {
  try {
    const stored = localStorage.getItem(CUSTOMER_STORAGE_KEY);

    if (!stored) return null;

    const parsed: unknown = JSON.parse(stored);

    if (
      typeof parsed !== "object" ||
      parsed === null ||
      !("id" in parsed) ||
      !("name" in parsed) ||
      typeof parsed.id !== "string" ||
      typeof parsed.name !== "string" ||
      !parsed.id.trim() ||
      !parsed.name.trim()
    ) {
      return null;
    }

    return parsed as CustomerProfile;
  } catch (error) {
    console.error(
      "Smart Cafe: Unable to load customer profile:",
      error,
    );

    return null;
  }
}

// =========================================================
// CUSTOMER PROVIDER
// =========================================================

export function CustomerProvider({
  children,
}: {
  children: ReactNode;
}) {
  const [profile, setProfile] =
    useState<CustomerProfile | null>(loadCustomerProfile);

  // -------------------------------------------------------
  // SAVE PROFILE TO LOCAL STORAGE
  // -------------------------------------------------------

  useEffect(() => {
    try {
      if (profile) {
        localStorage.setItem(
          CUSTOMER_STORAGE_KEY,
          JSON.stringify(profile),
        );
      } else {
        localStorage.removeItem(CUSTOMER_STORAGE_KEY);
      }
    } catch (error) {
      console.error(
        "Smart Cafe: Unable to save customer profile:",
        error,
      );
    }
  }, [profile]);

  // -------------------------------------------------------
  // CREATE OR UPDATE CUSTOMER PROFILE
  // -------------------------------------------------------

  function saveProfile(
    input: SaveCustomerProfileInput,
  ): CustomerProfile | null {
    const name = input.name.trim();

    if (!name) {
      return null;
    }

    const now = new Date().toISOString();

    const nextProfile: CustomerProfile = {
      id:
        profile?.id ??
        `CUS-${Date.now()}-${Math.floor(Math.random() * 100000)}`,

      name,
      phone: input.phone?.trim() || undefined,
      email: input.email?.trim() || undefined,

      createdAt: profile?.createdAt ?? now,
      updatedAt: now,
    };

    setProfile(nextProfile);

    return nextProfile;
  }

  // -------------------------------------------------------
  // CLEAR CUSTOMER PROFILE
  // -------------------------------------------------------

  function clearProfile() {
    setProfile(null);
  }

  // -------------------------------------------------------
  // PROVIDER VALUE
  // -------------------------------------------------------

  const value: CustomerContextType = {
    profile,
    isProfileComplete: Boolean(profile?.id && profile.name),
    saveProfile,
    clearProfile,
  };

  return (
    <CustomerContext.Provider value={value}>
      {children}
    </CustomerContext.Provider>
  );
}

// =========================================================
// CUSTOMER HOOK
// =========================================================

export function useCustomer() {
  const context = useContext(CustomerContext);

  if (!context) {
    throw new Error(
      "useCustomer must be used inside CustomerProvider.",
    );
  }

  return context;
}
