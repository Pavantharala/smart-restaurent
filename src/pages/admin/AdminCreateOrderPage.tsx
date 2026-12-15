
// ============================================================
// SMART CAFE - STAFF / ADMIN MANUAL ORDER CREATION
//
// Allows Staff and Admin to create walk-in orders for:
// - Dine-in
// - Waiting Lounge
// - Takeaway
//
// Important:
// - Only real Firebase Staff/Admin accounts can save orders.
// - Kitchen and local demo accounts cannot save orders.
// - Payments remain pending until verified by Staff/Admin.
// - Waiting Lounge queue entry is created after the order saves.
// ============================================================

import { useMemo, useState } from "react";
import type { FormEvent } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Printer } from "lucide-react";

import { useAuth } from "../../context/AuthContext";
import { useMenu } from "../../context/MenuContext";
import { useOrder } from "../../context/OrderContext";
import { useTable } from "../../context/TableContext";
import { useQueue } from "../../context/QueueContext";
import { useSettings } from "../../context/SettingsContext";
import { useReservation } from "../../context/ReservationContext";
import { buildOrderSlipText } from "../../components/orders/OrderSlipModal";

import type { MenuItem, MenuCustomization } from "../../types/Menu";
import type {
  Order,
  OrderType,
  PaymentMethod,
} from "../../types/Order";

import "./AdminCreateOrderPage.css";

// ============================================================
// LOCAL FORM TYPES
// ============================================================

interface DraftOrderItem {
  key: string;
  menuItem: MenuItem;
  quantity: number;
  customizations: MenuCustomization[];
  specialInstructions: string;
}

// ============================================================
// HELPER
// ============================================================

function formatPrice(amount: number) {
  return `₹${amount.toFixed(2)}`;
}

// ============================================================
// PAGE
// ============================================================

export default function AdminCreateOrderPage() {
  const { user, role, loading: authLoading } = useAuth();

  const { menuItems } = useMenu();
  const { createOrder } = useOrder();
  const { tables } = useTable();
  const { addToQueue } = useQueue();
  const { settings } = useSettings();
  const { reservations } = useReservation();

  // ----------------------------------------------------------
  // ROLE-BASED ACCESS
  // ----------------------------------------------------------

  const canCreateManualOrder =
    (role === "staff" || role === "admin") &&
    Boolean(user?.uid) &&
    !user!.uid.startsWith("local-");

  const ordersBackPath =
    role === "admin" ? "/admin/orders" : "/staff";

  const orderDetailsPath = (orderId: string) =>
    role === "admin"
      ? `/admin/orders/${orderId}`
      : `/staff/orders/${orderId}`;

  // ----------------------------------------------------------
  // FORM STATE
  // ----------------------------------------------------------

  const [searchParams] = useSearchParams();
  const queryReservationId = searchParams.get("reservationId")?.trim() || "";
  const prefilledReservation = queryReservationId
    ? reservations.find(
        (item) =>
          item.id === queryReservationId &&
          !item.orderId &&
          ["pending", "confirmed", "waiting", "checked-in"].includes(
            item.status,
          ),
      )
    : undefined;

  const [orderType, setOrderType] =
    useState<OrderType>("dine-in");

  const [customerName, setCustomerName] = useState(
    () => prefilledReservation?.customerName ?? "",
  );
  const [customerPhone, setCustomerPhone] = useState(
    () => prefilledReservation?.customerPhone ?? "",
  );
  const [customerEmail, setCustomerEmail] = useState("");

  const [selectedTableId, setSelectedTableId] = useState(
    () => prefilledReservation?.tableId ?? "",
  );
  const [selectedReservationId, setSelectedReservationId] = useState(
    () => prefilledReservation?.id ?? "",
  );

  const [partySize, setPartySize] = useState(2);

  const [paymentMethod, setPaymentMethod] =
    useState<PaymentMethod>("counter");

  const [orderNotes, setOrderNotes] = useState("");

  const [draftItems, setDraftItems] =
    useState<DraftOrderItem[]>([]);
  const [itemSearchQuery, setItemSearchQuery] = useState("");
  const [selectedCategory, setSelectedCategory] = useState("all");

  const [errorMessage, setErrorMessage] = useState("");
  const [queueWarning, setQueueWarning] = useState("");

  const [isSubmitting, setIsSubmitting] = useState(false);

  const [createdOrder, setCreatedOrder] =
    useState<Order | null>(null);

  // ----------------------------------------------------------
  // ENABLED PAYMENT METHODS
  // ----------------------------------------------------------

  const availablePaymentMethods = useMemo(() => {
    const methods: PaymentMethod[] = [];

    if (settings.upiPaymentsEnabled) {
      methods.push("upi");
    }

    if (settings.cardPaymentsEnabled) {
      methods.push("card");
    }

    if (settings.counterPaymentsEnabled) {
      methods.push("counter");
    }

    return methods;
  }, [
    settings.upiPaymentsEnabled,
    settings.cardPaymentsEnabled,
    settings.counterPaymentsEnabled,
  ]);

  const effectivePaymentMethod: PaymentMethod = availablePaymentMethods.includes(
    paymentMethod,
  )
    ? paymentMethod
    : availablePaymentMethods[0] ?? "counter";

  const eligibleReservations = useMemo(() => {
    return reservations.filter(
      (reservation) =>
        !reservation.orderId &&
        ["pending", "confirmed", "waiting", "checked-in"].includes(
          reservation.status,
        ),
    );
  }, [reservations]);

  const linkedReservation = useMemo(() => {
    if (orderType !== "dine-in" || !selectedReservationId) {
      return undefined;
    }

    return eligibleReservations.find(
      (reservation) => reservation.id === selectedReservationId,
    );
  }, [orderType, selectedReservationId, eligibleReservations]);

  // ----------------------------------------------------------
  // AVAILABLE DINE-IN TABLES
  // ----------------------------------------------------------

  const availableTables = useMemo(() => {
    return tables.filter((table) => {
      const isReservedClaimTable =
        linkedReservation?.tableId === table.id &&
        table.status === "reserved";

      return (
        table.isEnabled !== false &&
        (table.status === "available" || isReservedClaimTable) &&
        !table.orderId
      );
    });
  }, [tables, linkedReservation]);

  // ----------------------------------------------------------
  // AVAILABLE MENU ITEMS
  // ----------------------------------------------------------

  const availableMenuItems = useMemo(() => {
    return menuItems.filter((item) => item.isAvailable);
  }, [menuItems]);

  const menuCategories = useMemo(() => {
    const unique = new Set<string>();
    for (const item of availableMenuItems) {
      if (item.category) unique.add(item.category);
    }
    return Array.from(unique).sort();
  }, [availableMenuItems]);

  const filteredMenuItems = useMemo(() => {
    const q = itemSearchQuery.trim().toLowerCase();
    return availableMenuItems.filter((item) => {
      if (selectedCategory !== "all" && item.category !== selectedCategory) {
        return false;
      }
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q) ||
        (item.shortCode ?? "").toLowerCase().includes(q) ||
        (item.barcode ?? "").toLowerCase().includes(q)
      );
    });
  }, [availableMenuItems, selectedCategory, itemSearchQuery]);

  // ----------------------------------------------------------
  // ORDER TOTALS
  // ----------------------------------------------------------

  const subtotal = useMemo(() => {
    return draftItems.reduce((total, line) => {
      const customizationTotal =
        line.customizations.reduce(
          (sum, customization) =>
            sum + (customization.price ?? 0),
          0,
        );

      const unitPrice =
        line.menuItem.price + customizationTotal;

      return total + unitPrice * line.quantity;
    }, 0);
  }, [draftItems]);

  const gstRate = settings.gstRate ?? 0;
  const taxAmount = subtotal * (gstRate / 100);
  const rawTotalAmount = subtotal + taxAmount;
  const reservationCredit = linkedReservation
    ? Math.min(
        rawTotalAmount,
        Math.max(0, Number(linkedReservation.payment?.amountPaid) || 0),
      )
    : 0;
  const totalAmount = Math.max(0, rawTotalAmount - reservationCredit);

  // ----------------------------------------------------------
  // ADD MENU ITEM
  // ----------------------------------------------------------

  function handleAddItem(item: MenuItem) {
    setErrorMessage("");

    // Pre-select default option(s) for required customizationGroups so all items work seamlessly.
    const defaultGroupCustomizations: MenuCustomization[] = (
      item.customizationGroups ?? []
    ).flatMap((group) => {
      const minSel = group.minSelections ?? (group.required ? 1 : 0);
      if (minSel <= 0) return [];
      const availableOpts = (group.options ?? []).filter(
        (opt) => opt.isAvailable !== false,
      );
      return availableOpts.slice(0, minSel).map((option) => ({
        id: `${group.id}::${option.id}`,
        name: `${group.name}: ${option.name}`,
        price: Number(option.price ?? 0),
      }));
    });

    setDraftItems((previous) => {
      const hasAnyCustomizations =
        Boolean(item.customizations?.length) ||
        Boolean(item.customizationGroups?.length);

      const existingLine = !hasAnyCustomizations
        ? previous.find((line) => line.menuItem.id === item.id)
        : undefined;

      if (existingLine) {
        return previous.map((line) =>
          line.key === existingLine.key
            ? { ...line, quantity: line.quantity + 1 }
            : line,
        );
      }

      return [
        ...previous,
        {
          key: `${item.id}-${Date.now()}-${Math.random()}`,
          menuItem: item,
          quantity: 1,
          customizations: defaultGroupCustomizations,
          specialInstructions: "",
        },
      ];
    });
  }

  function toggleGroupOption(
    lineKey: string,
    groupId: string,
    groupName: string,
    selectionType: "single" | "multiple",
    option: { id: string; name: string; price: number },
  ) {
    const customId = `${groupId}::${option.id}`;
    const customEntry: MenuCustomization = {
      id: customId,
      name: `${groupName}: ${option.name}`,
      price: Number(option.price ?? 0),
    };

    setDraftItems((previous) =>
      previous.map((line) => {
        if (line.key !== lineKey) return line;
        const already = line.customizations.some((c) => c.id === customId);
        let updated: MenuCustomization[];
        if (selectionType === "single") {
          updated = [
            ...line.customizations.filter(
              (c) => !c.id.startsWith(`${groupId}::`),
            ),
            ...(already ? [] : [customEntry]),
          ];
        } else {
          updated = already
            ? line.customizations.filter((c) => c.id !== customId)
            : [...line.customizations, customEntry];
        }
        return { ...line, customizations: updated };
      }),
    );
  }

  // ----------------------------------------------------------
  // UPDATE ITEM QUANTITY
  // ----------------------------------------------------------

  function updateQuantity(key: string, quantity: number) {
    if (quantity < 1) {
      setDraftItems((previous) =>
        previous.filter((line) => line.key !== key),
      );
      return;
    }

    setDraftItems((previous) =>
      previous.map((line) =>
        line.key === key
          ? { ...line, quantity }
          : line,
      ),
    );
  }

  // ----------------------------------------------------------
  // TOGGLE FLAT CUSTOMIZATION
  // ----------------------------------------------------------

  function toggleCustomization(
    lineKey: string,
    customization: MenuCustomization,
  ) {
    setDraftItems((previous) =>
      previous.map((line) => {
        if (line.key !== lineKey) {
          return line;
        }

        const alreadySelected =
          line.customizations.some(
            (item) => item.id === customization.id,
          );

        const updatedCustomizations = alreadySelected
          ? line.customizations.filter(
              (item) => item.id !== customization.id,
            )
          : [...line.customizations, customization];

        return {
          ...line,
          customizations: updatedCustomizations,
        };
      }),
    );
  }

  // ----------------------------------------------------------
  // UPDATE SPECIAL INSTRUCTIONS
  // ----------------------------------------------------------

  function updateInstructions(
    lineKey: string,
    instructions: string,
  ) {
    setDraftItems((previous) =>
      previous.map((line) =>
        line.key === lineKey
          ? {
              ...line,
              specialInstructions: instructions,
            }
          : line,
      ),
    );
  }

  // ----------------------------------------------------------
  // REMOVE ITEM
  // ----------------------------------------------------------

  function removeItem(key: string) {
    setDraftItems((previous) =>
      previous.filter((line) => line.key !== key),
    );
  }

  // ----------------------------------------------------------
  // SUBMIT MANUAL ORDER
  // ----------------------------------------------------------

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    setErrorMessage("");
    setQueueWarning("");

    if (!canCreateManualOrder || !user?.uid) {
      setErrorMessage(
        "Only a real Staff or Admin Firebase account can create manual orders.",
      );
      return;
    }

    if (orderType === "takeaway" && !customerName.trim()) {
      setErrorMessage("Enter the customer's name for takeaway.");
      return;
    }

    if (draftItems.length === 0) {
      setErrorMessage("Add at least one menu item.");
      return;
    }

    if (availablePaymentMethods.length === 0) {
      setErrorMessage(
        "No payment methods are enabled. Enable a payment method in Admin Settings first.",
      );
      return;
    }

    if (!availablePaymentMethods.includes(effectivePaymentMethod)) {
      setErrorMessage(
        "Select a payment method that is currently enabled.",
      );
      return;
    }

    if (orderType === "dine-in") {
      if (!selectedTableId) {
        setErrorMessage("Select a table for this dine-in order.");
        return;
      }

      const tableStillAvailable = availableTables.some(
        (table) => table.id === selectedTableId,
      );

      if (!tableStillAvailable) {
        setErrorMessage(
          "That table is no longer available. Select another table.",
        );
        return;
      }
    }

    if (
      orderType === "waiting-lounge" &&
      (!Number.isInteger(partySize) || partySize < 1)
    ) {
      setErrorMessage("Enter a valid party size.");
      return;
    }

    setIsSubmitting(true);

    const selectedTableObj =
      orderType === "dine-in"
        ? tables.find((t) => t.id === selectedTableId)
        : undefined;
    const resolvedCustomerName =
      customerName.trim() ||
      (selectedTableObj
        ? `Table ${selectedTableObj.number} Guest`
        : "Walk-in Guest");

    try {
      // Save the order first.
      // The signed-in Staff/Admin Firebase UID is ownerUid.
      const order = await createOrder({
        ownerUid: user.uid,

        customer: {
          name: resolvedCustomerName,
          phone: customerPhone.trim() || undefined,
          email: customerEmail.trim() || undefined,
        },

        type: orderType,

        paymentMethod: effectivePaymentMethod,

        tableId:
          orderType === "dine-in"
            ? selectedTableId
            : undefined,

        reservationId:
          orderType === "dine-in" && linkedReservation
            ? linkedReservation.id
            : undefined,

        orderNotes: orderNotes.trim() || undefined,

        items: draftItems.map((line) => {
          const customizationTotal =
            line.customizations.reduce(
              (sum, customization) =>
                sum + (customization.price ?? 0),
              0,
            );

          return {
            menuItemId: line.menuItem.id,
            name: line.menuItem.name,
            basePrice: line.menuItem.price,
            customizations: line.customizations,
            unitPrice:
              line.menuItem.price + customizationTotal,
            quantity: line.quantity,
            specialInstructions:
              line.specialInstructions.trim() || undefined,
            image: line.menuItem.image,
          };
        }),
      });

      if (!order) {
        throw new Error(
          "The order could not be created. Please check the order details and try again.",
        );
      }

      // Waiting Lounge:
      // Create the queue entry only after the order is saved.
      if (orderType === "waiting-lounge") {
        try {
          addToQueue({
            customerId:
              order.customerId ?? `guest-${order.id}`,
            orderId: order.id,
            order,
            partySize,
            notifyWhenReady: true,
          });
        } catch (queueError) {
          console.error(
            "Manual order saved, but queue creation failed:",
            queueError,
          );

          setQueueWarning(
            "The order was saved successfully, but its Waiting Lounge queue entry could not be created. Do not submit this order again. Check the Queue Management page.",
          );
        }
      }

      // Remember the saved order so the form cannot create
      // a duplicate if queue creation had a problem.
      setCreatedOrder(order);

      setDraftItems([]);
      setOrderNotes("");
      setSelectedTableId("");
    } catch (error) {
      console.error("Manual order creation failed:", error);

      setErrorMessage(
        error instanceof Error
          ? error.message
          : "Something went wrong while creating the order.",
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  // ==========================================================
  // LOADING AND ACCESS CHECKS
  // ==========================================================

  if (authLoading) {
    return (
      <div className="admin-create-order-page">
        <p>Checking Staff / Admin access...</p>
      </div>
    );
  }

  if (!canCreateManualOrder) {
    return (
      <div className="admin-create-order-page">
        <div className="admin-create-order-message">
          <h1>Staff or Admin access required</h1>

          <p>
            Sign in with a real Firebase Staff or Admin account
            to create manual orders. Kitchen and local demo
            accounts cannot save orders.
          </p>

          <Link to={ordersBackPath}>
            Return to your panel
          </Link>
        </div>
      </div>
    );
  }

  // ==========================================================
  // PAGE UI
  // ==========================================================

  return (
    <div className="admin-create-order-page">
      <header className="admin-create-order-header">
        <div>
          <p className="admin-create-order-eyebrow">
            STAFF / ADMIN ORDER MANAGEMENT
          </p>

          <h1>Create Manual Order</h1>

          <p>
            Create a walk-in order for Dine-in, Waiting Lounge,
            or Takeaway customers.
          </p>
        </div>

        <Link
          to={ordersBackPath}
          className="admin-create-order-back"
        >
          Back to Panel
        </Link>
      </header>

      {createdOrder ? (
        <section className="admin-create-order-success">
          <h2>Order Created &amp; Slip Ready</h2>

          <p>
            Order ID: <strong>{createdOrder.id}</strong> · Type:{" "}
            <strong>{createdOrder.type.toUpperCase()}</strong>
            {createdOrder.tableId
              ? ` • Table ${
                  tables.find((t) => t.id === createdOrder.tableId)?.number ??
                  createdOrder.tableId
                }`
              : ""}
          </p>

          <p>
            Payment status: <strong>Pending verification</strong>
          </p>

          {queueWarning && (
            <p className="admin-create-order-error">{queueWarning}</p>
          )}

          <pre className="create-order-slip-preview">
            {buildOrderSlipText(
              createdOrder,
              settings,
              createdOrder.tableId
                ? tables.find((t) => t.id === createdOrder.tableId)?.number ??
                    createdOrder.tableId
                : undefined,
            )}
          </pre>

          <div className="admin-create-order-actions">
            <button
              type="button"
              onClick={() => {
                const tableNum = createdOrder.tableId
                  ? tables.find((t) => t.id === createdOrder.tableId)?.number ??
                    createdOrder.tableId
                  : undefined;
                const slipText = buildOrderSlipText(
                  createdOrder,
                  settings,
                  tableNum,
                );
                const win = window.open("", "_blank", "width=460,height=680");
                if (!win) {
                  window.print();
                  return;
                }
                const escaped = slipText
                  .replace(/&/g, "&amp;")
                  .replace(/</g, "&lt;")
                  .replace(/>/g, "&gt;");
                win.document.write(
                  `<!doctype html><html><head><title>Order Slip - ${createdOrder.id}</title><style>body{font-family:monospace;margin:16px;}pre{white-space:pre-wrap;font-size:13px;}</style></head><body><pre>${escaped}</pre><script>window.onload=function(){window.print();};</script></body></html>`,
                );
                win.document.close();
              }}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "7px",
                padding: "11px 18px",
                borderRadius: "10px",
                border: "none",
                background: "#7c2d12",
                color: "#ffffff",
                fontWeight: 700,
                cursor: "pointer",
              }}
            >
              <Printer size={16} />
              Print Order Slip
            </button>

            <button
              type="button"
              onClick={() => {
                setCreatedOrder(null);
                setCustomerName("");
                setCustomerPhone("");
                setCustomerEmail("");
                setSelectedTableId("");
                setSelectedReservationId("");
                setErrorMessage("");
                setQueueWarning("");
              }}
              className="admin-create-order-secondary-link"
              style={{ cursor: "pointer" }}
            >
              + Create Another Order
            </button>

            <Link
              to={orderDetailsPath(createdOrder.id)}
              className="admin-create-order-primary-link"
            >
              View Created Order
            </Link>

            <Link
              to={ordersBackPath}
              className="admin-create-order-secondary-link"
            >
              Return to Panel
            </Link>
          </div>
        </section>
      ) : (
        <form
          className="admin-create-order-form"
          onSubmit={handleSubmit}
        >
          {/* CUSTOMER DETAILS */}

          <section className="admin-create-order-section">
            <h2>
              Customer Details{" "}
              {orderType === "dine-in" && (
                <small style={{ fontSize: "13px", fontWeight: 500, color: "#666" }}>
                  (Optional for Dine-In)
                </small>
              )}
            </h2>

            <div className="admin-create-order-fields">
              <label>
                {orderType === "takeaway"
                  ? "Customer Name *"
                  : "Customer Name (Optional)"}
                <input
                  type="text"
                  value={customerName}
                  onChange={(event) =>
                    setCustomerName(event.target.value)
                  }
                  placeholder={
                    orderType === "dine-in"
                      ? "Optional (defaults to Table Guest)"
                      : "Enter customer name"
                  }
                  required={orderType === "takeaway"}
                />
              </label>

              <label>
                Phone Number (Optional)
                <input
                  type="tel"
                  value={customerPhone}
                  onChange={(event) =>
                    setCustomerPhone(event.target.value)
                  }
                  placeholder="Enter phone number"
                />
              </label>

              <label>
                Email (Optional)
                <input
                  type="email"
                  value={customerEmail}
                  onChange={(event) =>
                    setCustomerEmail(event.target.value)
                  }
                  placeholder="Enter email address"
                />
              </label>
            </div>
          </section>

          {/* ORDER TYPE & VISUAL TABLE BOXES */}

          <section className="admin-create-order-section">
            <h2>Order Type &amp; Table Selection</h2>

            <div className="create-order-type-pills" role="radiogroup" aria-label="Order Type">
              {(
                [
                  {
                    id: "dine-in",
                    title: "Dine-In (Tables)",
                    desc: "Select an available table box below",
                  },
                  {
                    id: "takeaway",
                    title: "Takeaway",
                    desc: "Select items and get takeaway order slip",
                  },
                  {
                    id: "waiting-lounge",
                    title: "Waiting Lounge",
                    desc: "Assign guest into waiting queue",
                  },
                ] as { id: OrderType; title: string; desc: string }[]
              ).map((option) => (
                <button
                  key={option.id}
                  type="button"
                  className={`create-order-type-pill ${
                    orderType === option.id ? "active" : ""
                  }`}
                  onClick={() => {
                    setOrderType(option.id);
                    setSelectedTableId("");
                    setSelectedReservationId("");
                  }}
                >
                  <strong>{option.title}</strong>
                  <small>{option.desc}</small>
                </button>
              ))}
            </div>

            {orderType === "dine-in" && eligibleReservations.length > 0 && (
              <label style={{ marginBottom: "14px", display: "block" }}>
                Claim Reservation Advance (Optional)
                <select
                  value={selectedReservationId}
                  onChange={(event) => {
                    const nextResId = event.target.value;
                    setSelectedReservationId(nextResId);
                    const match = eligibleReservations.find(
                      (r) => r.id === nextResId,
                    );
                    if (match) {
                      setSelectedTableId(match.tableId);
                      if (!customerName.trim()) {
                        setCustomerName(match.customerName);
                      }
                      if (!customerPhone.trim() && match.customerPhone) {
                        setCustomerPhone(match.customerPhone);
                      }
                    }
                  }}
                >
                  <option value="">No reservation linked</option>

                  {eligibleReservations.map((reservation) => {
                    const resTable = tables.find(
                      (t) => t.id === reservation.tableId,
                    );
                    return (
                      <option key={reservation.id} value={reservation.id}>
                        {reservation.customerName} •{" "}
                        {resTable
                          ? `Table ${resTable.number}`
                          : reservation.tableId}{" "}
                        • Paid ₹{reservation.payment?.amountPaid ?? 0} (
                        {reservation.id})
                      </option>
                    );
                  })}
                </select>
              </label>
            )}

            {orderType === "dine-in" && (
              <div>
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    flexWrap: "wrap",
                    gap: "8px",
                    marginBottom: "6px",
                  }}
                >
                  <strong>Select a Table Box *</strong>
                  <small style={{ color: "#57534e" }}>
                    {availableTables.length} of {tables.length} tables free
                  </small>
                </div>

                <div className="create-order-tables-grid">
                  {tables.map((table) => {
                    const isReservedClaimTable =
                      linkedReservation?.tableId === table.id &&
                      table.status === "reserved";
                    const selectable =
                      table.isEnabled !== false &&
                      (table.status === "available" || isReservedClaimTable) &&
                      !table.orderId;
                    const isSelected = selectedTableId === table.id;

                    const statusText =
                      table.isEnabled === false
                        ? "Disabled"
                        : isReservedClaimTable
                          ? "Reserved (Claim)"
                          : table.status === "available" && !table.orderId
                            ? "Available"
                            : table.orderId
                              ? "Occupied"
                              : table.status;

                    return (
                      <button
                        key={table.id}
                        type="button"
                        disabled={!selectable}
                        className={`create-order-table-box ${
                          isSelected ? "selected" : ""
                        }`}
                        onClick={() => setSelectedTableId(table.id)}
                      >
                        <strong style={{ fontSize: "15px" }}>
                          Table {table.number}
                        </strong>
                        <small>{table.capacity} Seats</small>
                        <span className="table-box-status">{statusText}</span>
                      </button>
                    );
                  })}
                </div>

                {availableTables.length === 0 && (
                  <p className="admin-create-order-error" style={{ marginTop: "10px" }}>
                    No available tables right now. Switch to Takeaway or Waiting Lounge.
                  </p>
                )}
              </div>
            )}

            {orderType === "waiting-lounge" && (
              <label>
                Party Size *
                <input
                  type="number"
                  min="1"
                  step="1"
                  value={partySize}
                  onChange={(event) =>
                    setPartySize(Number(event.target.value))
                  }
                  required
                />
              </label>
            )}
          </section>

          {/* MENU ITEMS */}

          <section className="admin-create-order-section">
            <h2>Menu Items ({filteredMenuItems.length} of {availableMenuItems.length})</h2>

            <p className="admin-create-order-help">
              Search or filter by category and add any menu item (including customised variants) to this order.
            </p>

            <div
              style={{
                display: "flex",
                flexWrap: "wrap",
                gap: "10px",
                marginBottom: "14px",
              }}
            >
              <input
                type="search"
                value={itemSearchQuery}
                onChange={(e) => setItemSearchQuery(e.target.value)}
                placeholder="Search item name, category, or short code..."
                aria-label="Search menu items"
                style={{
                  flex: "1 1 240px",
                  padding: "9px 12px",
                  borderRadius: "8px",
                  border: "1px solid #cbd5e1",
                  font: "inherit",
                }}
              />
              <select
                value={selectedCategory}
                onChange={(e) => setSelectedCategory(e.target.value)}
                aria-label="Filter by category"
                style={{
                  padding: "9px 12px",
                  borderRadius: "8px",
                  border: "1px solid #cbd5e1",
                  font: "inherit",
                }}
              >
                <option value="all">All Categories</option>
                {menuCategories.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>

            {filteredMenuItems.length === 0 ? (
              <p>No matching available menu items found.</p>
            ) : (
              <div className="admin-create-order-menu-grid">
                {filteredMenuItems.map((item) => (
                  <article
                    className="admin-create-order-menu-item"
                    key={item.id}
                  >
                    <div>
                      <h3>{item.name}</h3>
                      <p>
                        {item.category}
                        {item.customizationGroups?.length
                          ? " · Customisable"
                          : ""}
                      </p>

                      <strong>
                        {formatPrice(item.price)}
                      </strong>
                    </div>

                    <button
                      type="button"
                      onClick={() => handleAddItem(item)}
                    >
                      {item.customizationGroups?.length
                        ? "Add & Customise"
                        : "Add Item"}
                    </button>
                  </article>
                ))}
              </div>
            )}
          </section>

          {/* SELECTED ITEMS */}

          <section className="admin-create-order-section">
            <h2>Selected Items</h2>

            {draftItems.length === 0 ? (
              <p>No items added yet.</p>
            ) : (
              <div className="admin-create-order-selected-list">
                {draftItems.map((line) => {
                  const customizationTotal =
                    line.customizations.reduce(
                      (sum, customization) =>
                        sum + (customization.price ?? 0),
                      0,
                    );

                  const unitPrice =
                    line.menuItem.price + customizationTotal;

                  return (
                    <article
                      className="admin-create-order-selected-item"
                      key={line.key}
                    >
                      <div className="admin-create-order-item-heading">
                        <div>
                          <h3>{line.menuItem.name}</h3>

                          <p>
                            Unit price: {formatPrice(unitPrice)}
                          </p>
                        </div>

                        <button
                          type="button"
                          className="admin-create-order-remove"
                          onClick={() => removeItem(line.key)}
                        >
                          Remove
                        </button>
                      </div>

                      {line.menuItem.customizationGroups &&
                        line.menuItem.customizationGroups.length > 0 && (
                          <div className="admin-create-order-addons">
                            {line.menuItem.customizationGroups.map((group) => (
                              <div key={group.id} style={{ display: "grid", gap: "4px", marginBottom: "8px" }}>
                                <strong>
                                  {group.name}
                                  {group.required ? " (Required)" : ""}
                                </strong>
                                {(group.options ?? [])
                                  .filter((opt) => opt.isAvailable !== false)
                                  .map((option) => {
                                    const customId = `${group.id}::${option.id}`;
                                    const checked = line.customizations.some(
                                      (sel) => sel.id === customId,
                                    );
                                    return (
                                      <label key={customId}>
                                        <input
                                          type={
                                            group.selectionType === "single"
                                              ? "radio"
                                              : "checkbox"
                                          }
                                          name={
                                            group.selectionType === "single"
                                              ? `${line.key}-${group.id}`
                                              : undefined
                                          }
                                          checked={checked}
                                          onChange={() =>
                                            toggleGroupOption(
                                              line.key,
                                              group.id,
                                              group.name,
                                              group.selectionType,
                                              option,
                                            )
                                          }
                                        />
                                        {" "}
                                        {option.name}{" "}
                                        {option.price > 0
                                          ? `(+${formatPrice(option.price)})`
                                          : "(Included)"}
                                      </label>
                                    );
                                  })}
                              </div>
                            ))}
                          </div>
                        )}

                      {line.menuItem.customizations &&
                        line.menuItem.customizations.length > 0 && (
                          <div className="admin-create-order-addons">
                            <strong>Available Add-ons</strong>

                            {line.menuItem.customizations.map(
                              (customization) => {
                                const checked =
                                  line.customizations.some(
                                    (selected) =>
                                      selected.id === customization.id,
                                  );

                                return (
                                  <label key={customization.id}>
                                    <input
                                      type="checkbox"
                                      checked={checked}
                                      onChange={() =>
                                        toggleCustomization(
                                          line.key,
                                          customization,
                                        )
                                      }
                                    />

                                    {customization.name}
                                    {" "}
                                    (+{formatPrice(
                                      customization.price ?? 0,
                                    )})
                                  </label>
                                );
                              },
                            )}
                          </div>
                        )}

                      <label>
                        Special Instructions
                        <input
                          type="text"
                          value={line.specialInstructions}
                          onChange={(event) =>
                            updateInstructions(
                              line.key,
                              event.target.value,
                            )
                          }
                          placeholder="Optional instructions"
                        />
                      </label>

                      <div className="admin-create-order-quantity">
                        <span>Quantity</span>

                        <button
                          type="button"
                          onClick={() =>
                            updateQuantity(
                              line.key,
                              line.quantity - 1,
                            )
                          }
                        >
                          −
                        </button>

                        <strong>{line.quantity}</strong>

                        <button
                          type="button"
                          onClick={() =>
                            updateQuantity(
                              line.key,
                              line.quantity + 1,
                            )
                          }
                        >
                          +
                        </button>

                        <strong>
                          {formatPrice(unitPrice * line.quantity)}
                        </strong>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>

          {/* PAYMENT */}

          <section className="admin-create-order-section">
            <h2>Payment Method</h2>

            {availablePaymentMethods.length === 0 ? (
              <p className="admin-create-order-error">
                No payment methods are enabled. Enable one in
                Admin Settings before creating an order.
              </p>
            ) : (
              <label>
                Select Payment Method
                <select
                  value={effectivePaymentMethod}
                  onChange={(event) =>
                    setPaymentMethod(
                      event.target.value as PaymentMethod,
                    )
                  }
                >
                  {availablePaymentMethods.map((method) => (
                    <option key={method} value={method}>
                      {method === "upi"
                        ? "UPI"
                        : method === "card"
                          ? "Card"
                          : "Counter"}
                    </option>
                  ))}
                </select>
              </label>
            )}

            <p className="admin-create-order-help">
              Payment will remain pending until Staff/Admin
              verifies it. Selecting a payment method does not
              mark the order as paid.
            </p>
          </section>

          {/* NOTES */}

          <section className="admin-create-order-section">
            <h2>Order Notes</h2>

            <textarea
              value={orderNotes}
              onChange={(event) =>
                setOrderNotes(event.target.value)
              }
              placeholder="Optional notes for this order"
              rows={3}
            />
          </section>

          {/* TOTAL */}

          <section className="admin-create-order-total">
            <div>
              <span>Subtotal</span>
              <strong>{formatPrice(subtotal)}</strong>
            </div>

            <div>
              <span>GST ({gstRate}%)</span>
              <strong>{formatPrice(taxAmount)}</strong>
            </div>

            {reservationCredit > 0 && (
              <div>
                <span>Reservation Advance Claimed</span>
                <strong style={{ color: "#15803d" }}>
                  -{formatPrice(reservationCredit)}
                </strong>
              </div>
            )}

            <div className="admin-create-order-grand-total">
              <span>Total Amount</span>
              <strong>{formatPrice(totalAmount)}</strong>
            </div>
          </section>

          {errorMessage && (
            <p className="admin-create-order-error">
              {errorMessage}
            </p>
          )}

          <button
            type="submit"
            className="admin-create-order-submit"
            disabled={
              isSubmitting ||
              draftItems.length === 0 ||
              availablePaymentMethods.length === 0 ||
              (orderType === "dine-in" && !selectedTableId)
            }
          >
            {isSubmitting
              ? "Creating Order..."
              : orderType === "takeaway"
                ? "Create Takeaway Order & Get Slip"
                : orderType === "dine-in"
                  ? "Create Table Order & Get Slip"
                  : "Create Waiting Lounge Order"}
          </button>
        </form>
      )}
    </div>
  );
}
