import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import StoreClosedBanner from "../../src/components/customer/StoreClosedBanner";
import OrderStatusTracker from "../../src/components/orders/OrderStatusTracker";
import { getCustomerItemPrepDisplay } from "../../src/utils/kitchenItems";
import type { Order } from "../../src/types/Order";

const sampleOrder: Order = {
  id: "ARDD1526-9",
  type: "dine-in",
  status: "preparing",
  paymentStatus: "pending",
  paymentMethod: "counter",
  tableId: "T2",
  customer: {
    name: "Test Diner",
    phone: "9999999999",
  },
  items: [
    {
      lineId: "L1",
      menuItemId: "i1",
      name: "Chicken Manchuria",
      category: "food",
      basePrice: 259,
      customizations: [],
      unitPrice: 259,
      quantity: 1,
      totalPrice: 259,
      prepStatus: "preparing",
    },
  ],
  additionalItems: [],
  additionalBatches: [],
  subtotal: 259,
  gstRate: 5,
  taxAmount: 12.95,
  totalAmount: 271.95,
  createdAt: "2026-12-15T10:00:00.000Z",
  updatedAt: "2026-12-15T10:05:00.000Z",
};

describe("Customer & Kitchen UI Components (React Testing Library)", () => {
  it("renders StoreClosedBanner only when store is closed", () => {
    const { rerender } = render(
      <StoreClosedBanner
        restaurantName="Aroma Bakery"
        status={{
          isOpen: true,
          reason: "open",
          message: "Open",
          openingTimeLabel: "9:00 AM",
          closingTimeLabel: "10:00 PM",
        }}
      />,
    );
    expect(screen.queryByRole("alert")).toBeNull();

    rerender(
      <StoreClosedBanner
        restaurantName="Aroma Bakery"
        roomServiceName="Sri Sai Lodge - Room 102"
        status={{
          isOpen: false,
          reason: "outside-hours",
          message: "Ordering hours are 9:00 AM to 10:00 PM.",
          openingTimeLabel: "9:00 AM",
          closingTimeLabel: "10:00 PM",
        }}
      />,
    );
    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent("Sorry, currently Aroma Bakery is closed");
    expect(alert).toHaveTextContent("Sri Sai Lodge - Room 102");
  });

  it("renders OrderStatusTracker with live status, room-service call step, and cancellation", () => {
    const { rerender } = render(<OrderStatusTracker order={sampleOrder} />);
    expect(screen.getByText("Track Your Order")).toBeInTheDocument();
    expect(screen.getAllByText("Preparing").length).toBeGreaterThanOrEqual(1);

    rerender(
      <OrderStatusTracker
        order={{
          ...sampleOrder,
          type: "room-service",
          status: "payment-pending",
          roomServiceName: "Lodge Room 201",
        }}
      />,
    );
    expect(screen.getByText("Awaiting Call Verification")).toBeInTheDocument();

    rerender(
      <OrderStatusTracker
        order={{
          ...sampleOrder,
          status: "cancelled",
        }}
      />,
    );
    expect(screen.getByText("Order Cancelled")).toBeInTheDocument();
  });

  it("computes accurate item prep badge labels for kitchen and unavailable states", () => {
    const readyDisplay = getCustomerItemPrepDisplay(
      { ...sampleOrder.items[0], prepStatus: "ready" },
      "preparing",
    );
    expect(readyDisplay.label.toLowerCase()).toContain("ready");

    const unavailableDisplay = getCustomerItemPrepDisplay(
      { ...sampleOrder.items[0], itemStatus: "unavailable" },
      "preparing",
    );
    expect(unavailableDisplay.label.toLowerCase()).toContain("unavailable");
  });
});
