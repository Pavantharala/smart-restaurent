import type { MenuCategory } from "./Menu";
import type { PaymentRecord } from "./Order";

export type PosDiscountType = "none" | "percentage" | "fixed";
export type PosPaymentMode = "cash" | "upi" | "split";

export interface PosCartLine {
  lineId: string;
  menuItemId: string;
  name: string;
  category: MenuCategory;
  subCategory?: string;
  unitPrice: number;
  quantity: number;
  note?: string;
}

export interface PosTransaction {
  id: string; // e.g., SCP-20261205-A1B2C3
  receiptNumber: string;
  channel: "pos-counter";
  customerName: string;
  customerPhone?: string;
  items: PosCartLine[];
  subtotal: number;
  discountType: PosDiscountType;
  discountValue: number;
  discountAmount: number;
  discountReason?: string;
  taxableSubtotal: number;
  gstRate: number;
  taxAmount: number;
  totalAmount: number;
  paymentMode: PosPaymentMode;
  cashReceived: number;
  cashTendered?: number;
  changeReturned?: number;
  upiReceived: number;
  upiReference?: string;
  paymentRecords: PaymentRecord[];
  status: "completed" | "voided";
  inventoryDeducted: boolean;
  cashierUid: string;
  cashierEmail?: string;
  cashierRole: "admin" | "staff";
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export interface CreatePosTransactionInput {
  customerName?: string;
  customerPhone?: string;
  items: PosCartLine[];
  discountType: PosDiscountType;
  discountValue: number;
  discountReason?: string;
  gstRate: number;
  paymentMode: PosPaymentMode;
  cashReceived: number;
  cashTendered?: number;
  upiReceived: number;
  upiReference?: string;
  upiConfirmedByStaff: boolean;
  notes?: string;
}
