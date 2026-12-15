import type { CafeSettings } from "../types/Settings";

const UPI_VPA_REGEX = /^[A-Za-z0-9._-]{2,100}@[A-Za-z0-9.-]{2,64}$/;

export function isValidUpiVpa(upiId?: string | null): boolean {
  return UPI_VPA_REGEX.test((upiId ?? "").trim());
}

export function canOfferUpiPayment(params: {
  pendingAmount: number;
  orderStatus: string;
  settings: Pick<CafeSettings, "upiPaymentsEnabled" | "upiId" | "upiQrImage">;
}): boolean {
  const { pendingAmount, orderStatus, settings } = params;
  if (orderStatus === "cancelled" || pendingAmount <= 0) {
    return false;
  }
  if (!settings.upiPaymentsEnabled) {
    return false;
  }
  return isValidUpiVpa(settings.upiId) || Boolean(settings.upiQrImage?.trim());
}

export function buildUpiPaymentUri(params: {
  upiId?: string | null;
  payeeName?: string | null;
  amount: number;
  note: string;
}): string {
  const cleanedVpa = (params.upiId ?? "").trim();
  if (!isValidUpiVpa(cleanedVpa) || !Number.isFinite(params.amount) || params.amount <= 0) {
    return "";
  }

  const query = new URLSearchParams({
    pa: cleanedVpa,
    pn: (params.payeeName ?? "").trim() || "Aroma Bakery",
    am: params.amount.toFixed(2),
    cu: "INR",
    tn: params.note,
  });

  return `upi://pay?${query.toString()}`;
}
