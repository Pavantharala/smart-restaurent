import type { CafeSettings } from "../types/Settings";
import type { CafeTable, TableReservation } from "../types/Table";
import { formatCurrency } from "./formatCurrency";

function formatStatusLabel(status: TableReservation["status"]): string {
  switch (status) {
    case "pending":
      return "Pending Confirmation";
    case "confirmed":
      return "Confirmed";
    case "waiting":
      return "Waiting Lounge";
    case "checked-in":
      return "Arrived (Checked In)";
    case "completed":
      return "Completed";
    case "cancelled":
      return "Cancelled";
    case "no-show":
      return "No-Show";
    default:
      return status;
  }
}

/**
 * Generates a plain-text reservation slip for copying or thermal/browser printing.
 */
export function buildReservationSlipText(
  reservation: TableReservation,
  settings: CafeSettings,
  table?: CafeTable,
): string {
  const amountDue = reservation.payment?.amountDue ?? 0;
  const amountPaid = reservation.payment?.amountPaid ?? 0;
  const balance = Math.max(0, amountDue - amountPaid);

  const lines: string[] = [
    (settings.restaurantName || "AROMA BAKERY").toUpperCase(),
    settings.restaurantAddress || "",
    settings.restaurantPhone ? `Tel: ${settings.restaurantPhone}` : "",
    "========================================",
    "         TABLE RESERVATION SLIP",
    "========================================",
    `RESERVATION ID : ${reservation.id}`,
    `STATUS         : ${formatStatusLabel(reservation.status)}`,
    `GUEST          : ${reservation.customerName}`,
    reservation.customerPhone ? `PHONE          : ${reservation.customerPhone}` : "",
    `GUESTS         : ${reservation.partySize} ${reservation.partySize === 1 ? "Person" : "People"}`,
    `TABLE          : ${table ? `Table ${table.number} (${table.capacity} seats)` : reservation.tableId}`,
    `DATE           : ${reservation.slot.date}`,
    `TIME SLOT      : ${reservation.slot.startTime} - ${reservation.slot.endTime}`,
    "----------------------------------------",
    `ADVANCE DUE    : ${formatCurrency(amountDue)}`,
    `ADVANCE PAID   : ${formatCurrency(amountPaid)}`,
    `BALANCE        : ${formatCurrency(balance)}`,
    `PAYMENT METHOD : ${(reservation.payment?.method || "no-payment").toUpperCase()}`,
    reservation.payment?.transactionId
      ? `TXN REF        : ${reservation.payment.transactionId}`
      : "",
    reservation.orderId ? `LINKED ORDER   : ${reservation.orderId}` : "",
    "========================================",
    "IMPORTANT VERIFICATION NOTICE:",
    "Please copy or print this slip and keep",
    "your Reservation ID ready. Present it at",
    "the reception desk upon arrival so our",
    "staff can mark you Checked In and verify",
    "your booking to prevent unauthorized",
    "claims.",
    "========================================",
  ].filter(Boolean);

  return lines.join("\n");
}
