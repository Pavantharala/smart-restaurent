import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import {
  buildOrderIdPrefix,
  getMonthCode,
  getOrderTypeCode,
  type OrderIdChannel,
} from "../../src/utils/orderId";
import { computePosTotals } from "../../src/services/posFirestore";
import {
  recalculateBatchFinancials,
  recalculateOrderFinancials,
} from "../../src/utils/orderCancellation";
import {
  formatTime12h,
  getStoreAvailabilityStatus,
} from "../../src/utils/storeHours";
import {
  orderRequiresKitchen,
  partitionOrderItems,
} from "../../src/utils/kitchenItems";
import {
  buildPosWhatsAppMessage,
  buildWhatsAppOrderMessage,
  buildWhatsAppOrderUrl,
} from "../../src/utils/whatsappOrderShare";
import { buildPublicOrderTrackPayload } from "../../src/services/orderTrackFirestore";
import {
  buildUpiPaymentUri,
  canOfferUpiPayment,
} from "../../src/utils/upiPayment";
import { initialMenu } from "../../src/data/menu";
import { buildCustomCategoryInfo, menuCategories } from "../../src/data/categories";
import type { Order } from "../../src/types/Order";
import type { PosTransaction } from "../../src/types/Pos";

function makeSampleOrder(overrides: Partial<Order> = {}): Order {
  return {
    id: "ARDT1526-2",
    type: "takeaway",
    status: "confirmed",
    paymentStatus: "pending",
    paymentMethod: "counter",
    customer: {
      name: "Ravi Kumar",
      phone: "9876543210",
      email: "ravi@example.com",
    },
    items: [
      {
        lineId: "L1",
        menuItemId: "food-pizza-1",
        name: "Aroma Special Pizza",
        category: "food",
        basePrice: 299,
        customizations: [],
        unitPrice: 299,
        quantity: 1,
        totalPrice: 299,
        prepStatus: "preparing",
      },
      {
        lineId: "L2",
        menuItemId: "drink-shake-1",
        name: "Belgian Chocolate Shake",
        category: "drinks",
        basePrice: 140,
        customizations: [],
        unitPrice: 140,
        quantity: 1,
        totalPrice: 140,
        prepStatus: "queued",
      },
    ],
    additionalItems: [],
    additionalBatches: [],
    subtotal: 439,
    gstRate: 5,
    taxAmount: 21.95,
    totalAmount: 460.95,
    createdAt: "2026-12-15T10:00:00.000Z",
    updatedAt: "2026-12-15T10:05:00.000Z",
    ...overrides,
  };
}

describe("Order ID Generation & Uniqueness", () => {
  it("assigns unambiguous 1-to-2 letter month codes across all 12 calendar months", () => {
    const codes = Array.from({ length: 12 }, (_, monthIndex) =>
      getMonthCode(new Date(2026, monthIndex, 15)),
    );
    expect(new Set(codes).size).toBe(12);
    expect(codes[0]).toBe("JA"); // Jan
    expect(codes[5]).toBe("JN"); // Jun
    expect(codes[6]).toBe("JL"); // Jul
    expect(codes[11]).toBe("D"); // Dec
  });

  it("formats prefixes for every Smart Cafe channel accurately", () => {
    const sampleDate = new Date(2026, 11, 15); // 15 Dec 2026
    const expected: [OrderIdChannel, string][] = [
      ["dine-in", "ARDD1526"],
      ["takeaway", "ARDT1526"],
      ["waiting-lounge", "ARDW1526"],
      ["reservation", "ARDR1526"],
      ["room-service", "ARDRM1526"],
      ["counter-bill", "ARDC1526"],
    ];
    for (const [channel, prefix] of expected) {
      expect(getOrderTypeCode(channel).length).toBeGreaterThan(0);
      expect(buildOrderIdPrefix(channel, sampleDate)).toBe(prefix);
    }
  });
});

describe("POS GST, Discount & Total Calculations", () => {
  it("computes percentage discount and GST accurately", () => {
    const totals = computePosTotals({
      items: [
        {
          lineId: "1",
          menuItemId: "m1",
          name: "Pizza",
          category: "food",
          unitPrice: 300,
          quantity: 2,
        },
      ],
      discountType: "percentage",
      discountValue: 10,
      gstRate: 5,
    });
    expect(totals.subtotal).toBe(600);
    expect(totals.discountAmount).toBe(60);
    expect(totals.taxableSubtotal).toBe(540);
    expect(totals.taxAmount).toBe(27);
    expect(totals.totalAmount).toBe(567);
  });

  it("clamps oversized fixed discounts so totals never go negative", () => {
    const totals = computePosTotals({
      items: [
        {
          lineId: "1",
          menuItemId: "m1",
          name: "Brownie",
          category: "desserts",
          unitPrice: 120,
          quantity: 1,
        },
      ],
      discountType: "fixed",
      discountValue: 999,
      gstRate: 5,
    });
    expect(totals.discountAmount).toBe(120);
    expect(totals.taxableSubtotal).toBe(0);
    expect(totals.totalAmount).toBe(0);
  });
});

describe("Order Cancellation & Refund Financial Guards", () => {
  it("recalculates totals when an item is unavailable and caps refunds to collected money", () => {
    const paidOrder = makeSampleOrder({
      paymentStatus: "paid",
      collectedAmount: 460.95,
      items: [
        {
          ...makeSampleOrder().items[0],
          itemStatus: "unavailable",
        },
        makeSampleOrder().items[1],
      ],
    });
    const updatedPaid = recalculateOrderFinancials(paidOrder);
    expect(updatedPaid.subtotal).toBe(140);
    expect(updatedPaid.taxAmount).toBe(7);
    expect(updatedPaid.totalAmount).toBe(147);
    expect(updatedPaid.eligibleRefundAmount).toBe(313.95);

    const unpaidOrder = makeSampleOrder({
      paymentStatus: "pending",
      items: [
        {
          ...makeSampleOrder().items[0],
          itemStatus: "unavailable",
        },
        makeSampleOrder().items[1],
      ],
    });
    const updatedUnpaid = recalculateOrderFinancials(unpaidOrder);
    expect(updatedUnpaid.eligibleRefundAmount).toBe(0);
  });

  it("handles additional batch recalculation cleanly", () => {
    const batch = recalculateBatchFinancials({
      id: "B1",
      items: [
        {
          lineId: "B1-1",
          menuItemId: "x",
          name: "Fries",
          category: "snacks",
          basePrice: 100,
          customizations: [],
          unitPrice: 100,
          quantity: 1,
          totalPrice: 100,
          itemStatus: "cancelled",
        },
      ],
      status: "confirmed",
      paymentStatus: "paid",
      paymentMethod: "upi",
      subtotal: 100,
      gstRate: 5,
      taxAmount: 5,
      totalAmount: 105,
      createdAt: "2026-12-15T10:10:00.000Z",
    });
    expect(batch.totalAmount).toBe(0);
    expect(batch.eligibleRefundAmount).toBe(105);
  });
});

describe("Store Operating Hours & Closed Guard", () => {
  it("blocks ordering when manual closed switch is off", () => {
    const status = getStoreAvailabilityStatus({
      restaurantName: "Aroma Bakery",
      restaurantOpen: false,
      restaurantOpeningTime: "09:00",
      restaurantClosingTime: "23:00",
      enforceOperatingHours: true,
    });
    expect(status.isOpen).toBe(false);
    expect(status.reason).toBe("manual-closed");
    expect(formatTime12h("23:00")).toBe("11:00 PM");
  });

  it("handles overnight hours cleanly across midnight", () => {
    const base = {
      restaurantName: "Aroma Bakery",
      restaurantOpen: true,
      restaurantOpeningTime: "18:00",
      restaurantClosingTime: "02:00",
      enforceOperatingHours: true,
    };
    const lateNight = new Date(2026, 11, 15, 1, 15); // 01:15 AM
    const afternoon = new Date(2026, 11, 15, 14, 0); // 02:00 PM
    expect(getStoreAvailabilityStatus(base, lateNight).isOpen).toBe(true);
    expect(getStoreAvailabilityStatus(base, afternoon).isOpen).toBe(false);
  });
});

describe("Kitchen vs Staff Counter Routing", () => {
  it("routes drinks and desserts to staff counter while keeping food for Kitchen KDS", () => {
    const order = makeSampleOrder();
    const { kitchenItems, staffCounterItems } = partitionOrderItems(order.items);
    expect(kitchenItems.map((i) => i.name)).toEqual(["Aroma Special Pizza"]);
    expect(staffCounterItems.map((i) => i.name)).toEqual(["Belgian Chocolate Shake"]);
    expect(orderRequiresKitchen(order)).toBe(true);

    const drinksOnlyOrder = makeSampleOrder({
      items: [order.items[1]],
    });
    expect(orderRequiresKitchen(drinksOnlyOrder)).toBe(false);
  });
});

describe("WhatsApp Share Links & Sanitized Public Tracking Payload", () => {
  it("includes order details and self-service links in WhatsApp receipt messages", () => {
    const order = makeSampleOrder();
    const message = buildWhatsAppOrderMessage(order, "Aroma Bakery");
    expect(message).toContain("#ARDT1526-2");
    expect(message).toContain("/track?orderId=ARDT1526-2");
    expect(message).toContain("/menu");
    expect(message).toContain("/reserve-table");
    expect(message).toContain("/lucky-draw");

    const url = buildWhatsAppOrderUrl(order, "Aroma Bakery");
    expect(url).toContain("https://wa.me/919876543210?text=");
  });

  it("builds POS WhatsApp receipt without requiring phone number", () => {
    const posTx: PosTransaction = {
      id: "ARDC1526-4",
      receiptNumber: "ARDC1526-4",
      channel: "pos-counter",
      customerName: "Walk-in",
      items: [
        {
          lineId: "1",
          menuItemId: "m1",
          name: "Lava Cake",
          category: "desserts",
          unitPrice: 100,
          quantity: 1,
        },
      ],
      subtotal: 100,
      discountType: "none",
      discountValue: 0,
      discountAmount: 0,
      taxableSubtotal: 100,
      gstRate: 5,
      taxAmount: 5,
      totalAmount: 105,
      paymentMode: "cash",
      cashReceived: 105,
      upiReceived: 0,
      paymentRecords: [],
      status: "completed",
      inventoryDeducted: true,
      cashierUid: "staff-1",
      cashierRole: "staff",
      createdAt: "2026-12-15T10:00:00.000Z",
      updatedAt: "2026-12-15T10:00:00.000Z",
    };
    const msg = buildPosWhatsAppMessage(posTx, "Aroma Bakery");
    expect(msg).toContain("#ARDC1526-4");
    expect(msg).toContain("/track?orderId=ARDC1526-4");
  });

  it("strips customer PII from public orderTrack payload", () => {
    const order = makeSampleOrder();
    const trackPayload = buildPublicOrderTrackPayload(order) as unknown as Record<string, unknown>;
    expect(trackPayload.id).toBe("ARDT1526-2");
    expect(trackPayload.customer).toBeUndefined();
    expect(trackPayload.ownerUid).toBeUndefined();
    expect(JSON.stringify(trackPayload)).not.toContain("9876543210");
    expect(JSON.stringify(trackPayload)).not.toContain("ravi@example.com");
  });
});

describe("Customer Pay via UPI & Aroma Sweets & Bakery Catalog", () => {
  it("offers UPI payment for any unpaid active order regardless of initial counter/upi choice", () => {
    const enabled = canOfferUpiPayment({
      pendingAmount: 225,
      orderStatus: "confirmed",
      settings: {
        upiPaymentsEnabled: true,
        upiId: "aromabakery@okicici",
        upiQrImage: "",
      },
    });
    expect(enabled).toBe(true);

    const uri = buildUpiPaymentUri({
      upiId: "aromabakery@okicici",
      payeeName: "Aroma Bakery",
      amount: 225,
      note: "Order ARDD1526-4",
    });
    expect(uri).toContain("upi://pay?");
    expect(uri).toContain("pa=aromabakery%40okicici");
    expect(uri).toContain("am=225.00");
  });

  it("includes complete Aroma Sweets & Bakery categories and CSV menu catalog", () => {
    const catIds = menuCategories.map((c) => c.id);
    expect(catIds).toEqual(["food", "sweets", "cakes", "pastries", "bakery"]);

    const names = new Set(initialMenu.map((item) => item.name));
    expect(names.has("Muska Bun")).toBe(true);
    expect(names.has("Pinapple Pestry")).toBe(true);
    expect(names.has("Bundi Laddu")).toBe(true);
    expect(names.has("Venila")).toBe(true);
    expect(names.has("Sweetcorn Soup Veg")).toBe(true);
    expect(names.has("Aroma Special Pizza")).toBe(true);

    const eggPuff = initialMenu.find((item) => item.name === "Egg Puff");
    expect(eggPuff?.category).toBe("bakery");
    expect(eggPuff?.foodType).toBe("non-veg");

    const soup = initialMenu.find((item) => item.shortCode === "A132");
    expect(soup?.name).toBe("Sweetcorn Soup Veg");
    expect(soup?.price).toBe(80);

    // Every menu item must have its own unique existing local food photo under /images/menu/items/
    const imagePaths = initialMenu.map((item) => item.image ?? "");
    expect(imagePaths.every((img) => img.startsWith("/images/menu/items/"))).toBe(true);
    expect(new Set(imagePaths).size).toBe(initialMenu.length);
    for (const img of imagePaths) {
      const diskPath = path.resolve("public", img.replace(/^\/+/, ""));
      expect(fs.existsSync(diskPath), `Missing image asset: ${img}`).toBe(true);
    }

    // Custom categories for Inventory & Staff Items normalize cleanly
    const customCat = buildCustomCategoryInfo("Dry Fruits & Gift Boxes");
    expect(customCat?.id).toBe("dry-fruits-gift-boxes");
    expect(customCat?.name).toBe("Dry Fruits & Gift Boxes");
  });
});
