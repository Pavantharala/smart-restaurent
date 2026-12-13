export interface AdminSecurityConfig {
  adminPinHash: string;
  pinConfigured: boolean;
  requireAdminPinForSubmittedBillEdit: boolean;
  requireAdminPinForOrderReversal: boolean;
  requireAdminPinForPriceOrDiscountOverride: boolean;
  maxStaffDiscountPercentWithoutPin: number;
  blindCashClosingForStaff: boolean;
  updatedByUid?: string;
  updatedByEmail?: string;
  updatedAt?: string;
}

export type SecurityAuditActionType =
  | "submitted-bill-edit"
  | "submitted-bill-item-remove"
  | "price-override"
  | "pos-discount"
  | "order-reversal"
  | "held-bill-discard"
  | "cash-drawer-close"
  | "inventory-stock-decrease"
  | "pin-verification-failed"
  | "security-config-updated";

export interface SecurityAuditLog {
  id: string;
  actionType: SecurityAuditActionType;
  severity: "info" | "warning" | "critical";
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
  createdAt: string;
}
