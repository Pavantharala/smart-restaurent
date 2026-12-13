import {
  collection,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  setDoc,
  type Firestore,
  type Unsubscribe,
} from "firebase/firestore";

import { db } from "../firebase";
import type {
  AdminSecurityConfig,
  SecurityAuditActionType,
  SecurityAuditLog,
} from "../types/Security";

const ADMIN_SECURITY_COLLECTION = "adminSecurity";
const ADMIN_SECURITY_DOC_ID = "config";
const SECURITY_AUDIT_LOGS_COLLECTION = "securityAuditLogs";
const LOCAL_SECURITY_CONFIG_KEY = "smart-cafe-admin-security-config";
const LOCAL_AUDIT_LOGS_KEY = "smart-cafe-security-audit-logs";
const PIN_SALT = "smart-cafe-aroma-staff-sec-v1";
export const DEFAULT_FALLBACK_ADMIN_PIN = "1234";

export const DEFAULT_ADMIN_SECURITY_CONFIG: AdminSecurityConfig = {
  adminPinHash: "",
  pinConfigured: false,
  requireAdminPinForSubmittedBillEdit: true,
  requireAdminPinForOrderReversal: true,
  requireAdminPinForPriceOrDiscountOverride: true,
  maxStaffDiscountPercentWithoutPin: 0,
  blindCashClosingForStaff: true,
};

function removeUndefined<T extends Record<string, unknown>>(obj: T): T {
  const cleaned: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(obj)) {
    if (value !== undefined) {
      cleaned[key] = value;
    }
  }
  return cleaned as T;
}

export async function hashAdminPin(pin: string): Promise<string> {
  const normalized = `${PIN_SALT}:${pin.trim()}`;
  if (typeof crypto !== "undefined" && crypto.subtle) {
    const encoded = new TextEncoder().encode(normalized);
    const digest = await crypto.subtle.digest("SHA-256", encoded);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
  }

  // Deterministic fallback hash if SubtleCrypto is unavailable
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < normalized.length; i++) {
    const ch = normalized.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 0x01000193);
    h2 = Math.imul(h2 ^ ch, 0x85ebca6b);
  }
  return `${(h1 >>> 0).toString(16).padStart(8, "0")}${(h2 >>> 0)
    .toString(16)
    .padStart(8, "0")}`;
}

export async function verifyAdminPin(
  enteredPin: string,
  config: AdminSecurityConfig,
): Promise<boolean> {
  const trimmed = enteredPin.trim();
  if (!trimmed) return false;

  const candidateHash = await hashAdminPin(trimmed);
  if (config.pinConfigured && config.adminPinHash) {
    return candidateHash === config.adminPinHash;
  }

  const defaultHash = await hashAdminPin(DEFAULT_FALLBACK_ADMIN_PIN);
  return candidateHash === defaultHash;
}

function readLocalSecurityConfig(): AdminSecurityConfig {
  try {
    const raw = localStorage.getItem(LOCAL_SECURITY_CONFIG_KEY);
    if (!raw) return DEFAULT_ADMIN_SECURITY_CONFIG;
    const parsed = JSON.parse(raw) as Partial<AdminSecurityConfig>;
    return normalizeSecurityConfig(parsed);
  } catch {
    return DEFAULT_ADMIN_SECURITY_CONFIG;
  }
}

export function normalizeSecurityConfig(
  raw?: Partial<AdminSecurityConfig> | null,
): AdminSecurityConfig {
  if (!raw || typeof raw !== "object") {
    return { ...DEFAULT_ADMIN_SECURITY_CONFIG };
  }

  return {
    adminPinHash:
      typeof raw.adminPinHash === "string" ? raw.adminPinHash : "",
    pinConfigured: raw.pinConfigured === true && Boolean(raw.adminPinHash),
    requireAdminPinForSubmittedBillEdit:
      raw.requireAdminPinForSubmittedBillEdit !== false,
    requireAdminPinForOrderReversal:
      raw.requireAdminPinForOrderReversal !== false,
    requireAdminPinForPriceOrDiscountOverride:
      raw.requireAdminPinForPriceOrDiscountOverride !== false,
    maxStaffDiscountPercentWithoutPin: Math.max(
      0,
      Math.min(
        100,
        Number(raw.maxStaffDiscountPercentWithoutPin ?? 0) || 0,
      ),
    ),
    blindCashClosingForStaff: raw.blindCashClosingForStaff !== false,
    updatedByUid:
      typeof raw.updatedByUid === "string" ? raw.updatedByUid : undefined,
    updatedByEmail:
      typeof raw.updatedByEmail === "string" ? raw.updatedByEmail : undefined,
    updatedAt: typeof raw.updatedAt === "string" ? raw.updatedAt : undefined,
  };
}

export function subscribeToAdminSecurityConfig(
  onConfig: (config: AdminSecurityConfig) => void,
  onError?: (error: Error) => void,
  firestore: Firestore = db,
): Unsubscribe {
  const ref = doc(firestore, ADMIN_SECURITY_COLLECTION, ADMIN_SECURITY_DOC_ID);
  return onSnapshot(
    ref,
    (snap) => {
      if (!snap.exists()) {
        onConfig(readLocalSecurityConfig());
        return;
      }
      const normalized = normalizeSecurityConfig(
        snap.data() as Partial<AdminSecurityConfig>,
      );
      try {
        localStorage.setItem(
          LOCAL_SECURITY_CONFIG_KEY,
          JSON.stringify(normalized),
        );
      } catch {
        // Ignore storage errors
      }
      onConfig(normalized);
    },
    (error) => {
      if ((error as { code?: string }).code === "permission-denied") {
        console.warn(
          "Smart Cafe: Using local security config (deploy firestore.rules if running on production Firebase).",
        );
      } else {
        console.error("Smart Cafe: Security config listener error:", error);
      }
      onConfig(readLocalSecurityConfig());
      onError?.(error);
    },
  );
}

export async function saveAdminSecurityConfigInFirestore(
  input: {
    requireAdminPinForSubmittedBillEdit: boolean;
    requireAdminPinForOrderReversal: boolean;
    requireAdminPinForPriceOrDiscountOverride: boolean;
    maxStaffDiscountPercentWithoutPin: number;
    blindCashClosingForStaff: boolean;
    newAdminPin?: string;
    currentConfig: AdminSecurityConfig;
  },
  actor: { uid: string; email?: string },
  firestore: Firestore = db,
): Promise<AdminSecurityConfig> {
  const trimmedPin = input.newAdminPin?.trim() ?? "";
  if (trimmedPin && (trimmedPin.length < 4 || trimmedPin.length > 8 || !/^\d+$/.test(trimmedPin))) {
    throw new Error("Admin Approval PIN must be 4 to 8 digits.");
  }

  const nextHash = trimmedPin
    ? await hashAdminPin(trimmedPin)
    : input.currentConfig.adminPinHash;
  const pinConfigured = Boolean(nextHash);
  const now = new Date().toISOString();

  const payload: AdminSecurityConfig = removeUndefined({
    adminPinHash: nextHash,
    pinConfigured,
    requireAdminPinForSubmittedBillEdit:
      input.requireAdminPinForSubmittedBillEdit,
    requireAdminPinForOrderReversal: input.requireAdminPinForOrderReversal,
    requireAdminPinForPriceOrDiscountOverride:
      input.requireAdminPinForPriceOrDiscountOverride,
    maxStaffDiscountPercentWithoutPin: Math.max(
      0,
      Math.min(100, Number(input.maxStaffDiscountPercentWithoutPin) || 0),
    ),
    blindCashClosingForStaff: input.blindCashClosingForStaff,
    updatedByUid: actor.uid,
    updatedByEmail: actor.email,
    updatedAt: now,
  });

  try {
    localStorage.setItem(LOCAL_SECURITY_CONFIG_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage errors
  }

  if (!actor.uid.startsWith("local-")) {
    await setDoc(
      doc(firestore, ADMIN_SECURITY_COLLECTION, ADMIN_SECURITY_DOC_ID),
      payload,
    );
  }

  return payload;
}

function createAuditLogId(): string {
  return `SECLOG-${crypto.randomUUID().replace(/-/g, "").slice(0, 14)}`;
}

function appendLocalAuditLog(entry: SecurityAuditLog) {
  try {
    const raw = localStorage.getItem(LOCAL_AUDIT_LOGS_KEY);
    const prev = raw ? (JSON.parse(raw) as SecurityAuditLog[]) : [];
    const next = [entry, ...(Array.isArray(prev) ? prev : [])].slice(0, 300);
    localStorage.setItem(LOCAL_AUDIT_LOGS_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage errors
  }
}

export function getLocalSecurityAuditLogs(): SecurityAuditLog[] {
  try {
    const raw = localStorage.getItem(LOCAL_AUDIT_LOGS_KEY);
    const parsed = raw ? (JSON.parse(raw) as SecurityAuditLog[]) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export async function recordSecurityAuditLog(
  input: {
    actionType: SecurityAuditActionType;
    severity?: "info" | "warning" | "critical";
    summary: string;
    reason?: string;
    orderId?: string;
    amountImpact?: number;
    beforeSnapshot?: string;
    afterSnapshot?: string;
    actorUid: string;
    actorEmail?: string;
    actorRole: "admin" | "staff" | "kitchen";
    verifiedByAdmin: boolean;
    adminVerifierLabel?: string;
  },
  firestore: Firestore = db,
): Promise<SecurityAuditLog> {
  const id = createAuditLogId();
  const now = new Date().toISOString();
  const entry: SecurityAuditLog = removeUndefined({
    id,
    actionType: input.actionType,
    severity: input.severity ?? "info",
    summary: input.summary,
    reason: input.reason?.trim() || undefined,
    orderId: input.orderId?.trim() || undefined,
    amountImpact:
      input.amountImpact !== undefined && Number.isFinite(input.amountImpact)
        ? Math.round(input.amountImpact * 100) / 100
        : undefined,
    beforeSnapshot: input.beforeSnapshot,
    afterSnapshot: input.afterSnapshot,
    actorUid: input.actorUid,
    actorEmail: input.actorEmail,
    actorRole: input.actorRole,
    verifiedByAdmin: input.verifiedByAdmin,
    adminVerifierLabel: input.adminVerifierLabel?.trim() || undefined,
    createdAt: now,
  });

  appendLocalAuditLog(entry);

  if (!input.actorUid.startsWith("local-")) {
    try {
      await setDoc(doc(firestore, SECURITY_AUDIT_LOGS_COLLECTION, id), entry);
    } catch (error) {
      console.error("Smart Cafe: Failed to write security audit log:", error);
    }
  }

  return entry;
}

export function subscribeToSecurityAuditLogs(
  onLogs: (logs: SecurityAuditLog[]) => void,
  onError?: (error: Error) => void,
  firestore: Firestore = db,
): Unsubscribe {
  const q = query(
    collection(firestore, SECURITY_AUDIT_LOGS_COLLECTION),
    orderBy("createdAt", "desc"),
    limit(250),
  );

  return onSnapshot(
    q,
    (snapshot) => {
      const firestoreLogs = snapshot.docs.map(
        (d) => d.data() as SecurityAuditLog,
      );
      onLogs(firestoreLogs);
    },
    (error) => {
      console.error("Smart Cafe: Security audit logs listener error:", error);
      onLogs(getLocalSecurityAuditLogs());
      onError?.(error);
    },
  );
}
