import type { Order, OrderItem } from "../types/Order";
import type { PosTransaction } from "../types/Pos";

export function getCustomerAppBaseUrl(): string {
  if (typeof window !== "undefined" && window.location?.origin) {
    return window.location.origin;
  }
  return "https://smart-restaurent-6837a.web.app";
}

function formatDigitsForWhatsApp(phone?: string): string | null {
  const digits = (phone || "").replace(/\D/g, "");
  if (digits.length < 7) return null;
  return digits.length === 10 ? `91${digits}` : digits;
}

function formatServiceLabel(
  order: Order,
  tableLabel?: number | string,
): string {
  if (order.type === "dine-in") {
    return `Dine-In${tableLabel ? ` • Table ${tableLabel}` : ""}`;
  }
  if (order.type === "room-service") {
    return `Room Service${order.roomServiceName ? ` • ${order.roomServiceName}` : ""}`;
  }
  if (order.type === "waiting-lounge") {
    return "Waiting Lounge";
  }
  return "Takeaway";
}

function collectActiveOrderItems(order: Order): OrderItem[] {
  const baseItems = Array.isArray(order.items) ? order.items : [];
  const batchItems = (order.additionalBatches ?? [])
    .filter((batch) => batch.status !== "cancelled")
    .flatMap((batch) => batch.items ?? []);
  return [...baseItems, ...batchItems].filter(
    (item) => item.itemStatus !== "cancelled" && item.itemStatus !== "unavailable",
  );
}

export function buildWhatsAppOrderMessage(
  order: Order,
  restaurantName: string,
  tableLabel?: number | string,
): string {
  const baseUrl = getCustomerAppBaseUrl();
  const brand = (restaurantName || "Aroma Bakery").trim();
  const serviceLine = formatServiceLabel(order, tableLabel);
  const allItems = collectActiveOrderItems(order);
  const previewItems = allItems.slice(0, 8);
  const remainingCount = allItems.length - previewItems.length;

  const itemLines = previewItems.map(
    (item) =>
      `  • ${item.quantity}× ${item.name} — ₹${(Number(item.unitPrice || 0) * Number(item.quantity || 1)).toFixed(0)}`,
  );
  if (remainingCount > 0) {
    itemLines.push(`  • +${remainingCount} more item(s)`);
  }

  const lines: string[] = [
    `*${brand}* ✨`,
    `━━━━━━━━━━━━━━━━━━━━`,
    `🧾 *Order:* #${order.id}`,
    `🍽️ *Service:* ${serviceLine}`,
    `📌 *Order Status:* ${order.status.toUpperCase()}`,
    `💳 *Payment:* ${order.paymentStatus.toUpperCase()} • *₹${Number(order.totalAmount || 0).toFixed(2)}*`,
  ];

  if (itemLines.length > 0) {
    lines.push("", `🧁 *Order Items (${allItems.length}):*`, ...itemLines);
  }

  lines.push(
    "",
    `━━━━━━━━━━━━━━━━━━━━`,
    `📲 *Customer Self-Service Links:*`,
    `🔎 *Live Order Status:* ${baseUrl}/track?orderId=${encodeURIComponent(order.id)}`,
    `🛒 *Order Food / Order More:* ${baseUrl}/menu`,
    `🪑 *Reserve a Table:* ${baseUrl}/reserve-table`,
    `🎁 *Lucky Draw:* ${baseUrl}/lucky-draw`,
    `🎮 *Cafe Games:* ${baseUrl}/games`,
    "",
    `Thank you for ordering with *${brand}*!`,
  );

  return lines.join("\n");
}

export function buildWhatsAppOrderUrl(
  order: Order,
  restaurantName: string,
  tableLabel?: number | string,
): string | null {
  const intlDigits = formatDigitsForWhatsApp(order.customer?.phone);
  if (!intlDigits) return null;
  const text = buildWhatsAppOrderMessage(order, restaurantName, tableLabel);
  return `https://wa.me/${intlDigits}?text=${encodeURIComponent(text)}`;
}

export function buildWhatsAppOrderPickerUrl(
  order: Order,
  restaurantName: string,
  tableLabel?: number | string,
): string {
  const text = buildWhatsAppOrderMessage(order, restaurantName, tableLabel);
  return `https://wa.me/?text=${encodeURIComponent(text)}`;
}

export function buildPosWhatsAppMessage(
  tx: PosTransaction,
  restaurantName: string,
): string {
  const baseUrl = getCustomerAppBaseUrl();
  const brand = (restaurantName || "Aroma Bakery").trim();
  const previewItems = tx.items.slice(0, 8);
  const remainingCount = tx.items.length - previewItems.length;

  const itemLines = previewItems.map(
    (item) =>
      `  • ${item.quantity}× ${item.name} — ₹${(Number(item.unitPrice || 0) * Number(item.quantity || 1)).toFixed(0)}`,
  );
  if (remainingCount > 0) {
    itemLines.push(`  • +${remainingCount} more item(s)`);
  }

  const lines: string[] = [
    `*${brand}* ✨`,
    `━━━━━━━━━━━━━━━━━━━━`,
    `🧾 *Bill / Receipt:* #${tx.receiptNumber}`,
    `👤 *Guest:* ${tx.customerName || "Walk-in Guest"}`,
    `💳 *Paid (${tx.paymentMode.toUpperCase()}):* *₹${Number(tx.totalAmount || 0).toFixed(2)}*`,
  ];

  if (tx.externalOrderRef) {
    lines.push(`🔗 *Reference:* #${tx.externalOrderRef}`);
  }

  if (itemLines.length > 0) {
    lines.push("", `🧁 *Items (${tx.items.length}):*`, ...itemLines);
  }

  const trackId = tx.receiptNumber || tx.id;
  lines.push(
    "",
    `━━━━━━━━━━━━━━━━━━━━`,
    `📲 *Order Online & Explore ${brand}:*`,
    `🔎 *Order Status / Lookup:* ${baseUrl}/track?orderId=${encodeURIComponent(trackId)}`,
    `🛒 *Order Online Menu:* ${baseUrl}/menu`,
    `🪑 *Reserve a Table:* ${baseUrl}/reserve-table`,
    `🎁 *Lucky Draw:* ${baseUrl}/lucky-draw`,
    `🎮 *Cafe Games:* ${baseUrl}/games`,
    "",
    `Thank you for visiting *${brand}*!`,
  );

  return lines.join("\n");
}

export function buildPosWhatsAppUrl(
  tx: PosTransaction,
  restaurantName: string,
): string {
  const intlDigits = formatDigitsForWhatsApp(tx.customerPhone);
  const text = buildPosWhatsAppMessage(tx, restaurantName);
  return intlDigits
    ? `https://wa.me/${intlDigits}?text=${encodeURIComponent(text)}`
    : `https://wa.me/?text=${encodeURIComponent(text)}`;
}
