
import {
  useEffect,
  useMemo,
  useState,
  type FormEvent,
} from "react";

import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Clock3,
  CreditCard,
  MapPin,
  ShoppingBag,
  UserRound,
  Utensils,
  Wallet,
} from "lucide-react";

import {
  Link,
  useNavigate,
} from "react-router-dom";

import { useCart } from "../../context/CartContext";
import { useOrder } from "../../context/OrderContext";
import { useTable } from "../../context/TableContext";
import { useQueue } from "../../context/QueueContext";
import { useCustomer } from "../../context/CustomerContext";
import { useSettings } from "../../context/SettingsContext";

import { QRCodeSVG } from "qrcode.react";

import type {
  OrderType,
  PaymentMethod,
} from "../../types/Order";

import { formatCurrency } from "../../utils/formatCurrency";

import "./CheckoutPage.css";

// ============================================================
// SMART CAFE - PREMIUM CUSTOMER CHECKOUT
// Phase 32.17 - Checkout State Synchronization Cleanup
// ============================================================

const PENDING_QUEUE_RETRY_KEY =
  "smart-cafe-pending-queue-retry";

const CURRENT_QUEUE_ENTRY_KEY =
  "smart-cafe-current-queue-entry";

const MIN_PARTY_SIZE = 1;
const MAX_PARTY_SIZE = 20;

interface PendingQueueRetry {
  orderId: string;
  partySize: number;
}

// ============================================================
// WAITING LOUNGE RETRY STORAGE
// ============================================================

// This function only reads storage.
// It does not modify localStorage during rendering.

function loadPendingQueueRetry(): PendingQueueRetry | null {
  try {
    const stored = localStorage.getItem(
      PENDING_QUEUE_RETRY_KEY,
    );

    if (!stored) {
      return null;
    }

    const parsed: unknown = JSON.parse(stored);

    if (
      !parsed ||
      typeof parsed !== "object" ||
      !("orderId" in parsed) ||
      !("partySize" in parsed)
    ) {
      return null;
    }

    const orderId = parsed.orderId;
    const partySize = Number(parsed.partySize);

    if (
      typeof orderId !== "string" ||
      !orderId.trim() ||
      !Number.isInteger(partySize) ||
      partySize < MIN_PARTY_SIZE ||
      partySize > MAX_PARTY_SIZE
    ) {
      return null;
    }

    return {
      orderId,
      partySize,
    };
  } catch (error) {
    console.error(
      "Smart Cafe: Unable to read pending queue retry.",
      error,
    );

    return null;
  }
}

function savePendingQueueRetry(
  orderId: string,
  partySize: number,
): void {
  localStorage.setItem(
    PENDING_QUEUE_RETRY_KEY,
    JSON.stringify({
      orderId,
      partySize,
    }),
  );
}

function clearPendingQueueRetry(): void {
  try {
    localStorage.removeItem(
      PENDING_QUEUE_RETRY_KEY,
    );
  } catch (error) {
    console.error(
      "Smart Cafe: Unable to clear pending queue retry.",
      error,
    );
  }
}

function saveCurrentQueueEntry(
  queueEntryId: string,
): void {
  try {
    localStorage.setItem(
      CURRENT_QUEUE_ENTRY_KEY,
      queueEntryId,
    );
  } catch (error) {
    console.error(
      "Smart Cafe: Unable to save current queue entry.",
      error,
    );
  }
}

// ============================================================
// COMPONENT
// ============================================================

export default function CheckoutPage() {
  const navigate = useNavigate();

  // CART

  const {
    items,
    subtotal,
    clearCart,
  } = useCart();

  // ORDER

  const {
    createOrder,
    orders,
  } = useOrder();

  // CUSTOMER

  const { profile } = useCustomer();

  // QUEUE

  const { addToQueue } = useQueue();

  // TABLE

  const {
    selectedTable,
    tables,
  } = useTable();

  // SETTINGS

  const { settings } = useSettings();

  // ==========================================================
  // ENABLED PAYMENT METHODS
  // ==========================================================

  const enabledPaymentMethods = useMemo(() => {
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

  // ==========================================================
  // RESTORE SAVED WAITING LOUNGE RETRY
  // ==========================================================

  // OrderContext loads orders synchronously from localStorage.
  // Therefore, the saved retry can be matched during initialization.

  const [restoredQueueRetry] = useState(() => {
    const savedRetry = loadPendingQueueRetry();

    if (!savedRetry) {
      return null;
    }

    const existingOrder = orders.find(
      (order) => order.id === savedRetry.orderId,
    );

    if (
      !existingOrder ||
      existingOrder.type !== "waiting-lounge"
    ) {
      return null;
    }

    return {
      order: existingOrder,
      partySize: savedRetry.partySize,
    };
  });

  // Remove an invalid or stale retry record.
  // This effect only cleans storage and does not update React state.

  // Remove an invalid or stale retry record safely.
// Storage failures must not interrupt the checkout page.

useEffect(() => {
  if (restoredQueueRetry) {
    return;
  }

  try {
    const stored = localStorage.getItem(
      PENDING_QUEUE_RETRY_KEY,
    );

    if (stored) {
      clearPendingQueueRetry();
    }
  } catch (error) {
    console.error(
      "Smart Cafe: Unable to check pending queue retry storage.",
      error,
    );
  }
}, [restoredQueueRetry]);

  // ==========================================================
  // CUSTOMER DETAILS
  // ==========================================================

  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");

  // ==========================================================
  // ORDER TYPE
  // ==========================================================

  const [orderType, setOrderType] =
    useState<OrderType>(() =>
      restoredQueueRetry
        ? "waiting-lounge"
        : "dine-in",
    );

  // ==========================================================
  // PARTY SIZE
  // ==========================================================

  const [partySize, setPartySize] = useState(
    () => restoredQueueRetry?.partySize ?? 2,
  );

  const [partySizeInput, setPartySizeInput] =
    useState(() =>
      String(restoredQueueRetry?.partySize ?? 2),
    );

  // ==========================================================
  // TABLE SELECTION
  // ==========================================================

  // Keep the customer's manual selection as state.
  // The actual valid selection is derived below.

  const [selectedTableIdState, setSelectedTableId] =
    useState<string | undefined>(
      () => selectedTable?.id,
    );

  // ==========================================================
  // PAYMENT
  // ==========================================================

  const [paymentMethod, setPaymentMethod] =
    useState<PaymentMethod>("counter");

  // Select a valid payment method without a state-update effect.

  const effectivePaymentMethod: PaymentMethod =
    enabledPaymentMethods.includes(paymentMethod)
      ? paymentMethod
      : enabledPaymentMethods[0] ?? "counter";

  // ==========================================================
  // NOTES
  // ==========================================================

  const [orderNotes, setOrderNotes] = useState("");

  // ==========================================================
  // SUBMISSION
  // ==========================================================

  const [submitError, setSubmitError] = useState("");

  const [isSubmitting, setIsSubmitting] =
    useState(false);

  // ==========================================================
  // WAITING LOUNGE RETRY STATE
  // ==========================================================

  const [pendingQueueOrder, setPendingQueueOrder] =
    useState<ReturnType<typeof createOrder> | null>(
      () => restoredQueueRetry?.order ?? null,
    );

  // ==========================================================
  // SUITABLE TABLES
  // ==========================================================

  const suitableTables = useMemo(() => {
    return tables.filter((table) => {
      return (
        table.isEnabled !== false &&
        table.status === "available" &&
        !table.orderId &&
        table.capacity >= partySize
      );
    });
  }, [tables, partySize]);

  // ==========================================================
  // DERIVED SELECTED TABLE
  // ==========================================================

  // Priority:
  // 1. Keep the customer's current selection if still suitable.
  // 2. Otherwise use the QR-selected table if suitable.
  // 3. Otherwise use the first suitable table.
  // 4. If none exist, return undefined.

  const selectedTableId =
    suitableTables.some(
      (table) => table.id === selectedTableIdState,
    )
      ? selectedTableIdState
      : selectedTable &&
          suitableTables.some(
            (table) => table.id === selectedTable.id,
          )
        ? selectedTable.id
        : suitableTables[0]?.id;

  // ==========================================================
  // GST CALCULATIONS
  // ==========================================================

  const gstRate = Math.max(
    0,
    Math.min(100, Number(settings.gstRate) || 0),
  );

  const taxAmount = useMemo(
    () => subtotal * (gstRate / 100),
    [subtotal, gstRate],
  );

  const totalAmount = subtotal + taxAmount;

  // ==========================================================
  // UPI PAYMENT URI
  // ==========================================================

  // This QR generates a payment request.
  // It does not verify whether payment was completed.

  const upiPaymentUri = useMemo(() => {
    const validUpiId =
      /^[A-Za-z0-9._-]{2,100}@[A-Za-z0-9.-]{2,64}$/.test(
        settings.upiId.trim(),
      );

    if (
      !validUpiId ||
      !Number.isFinite(totalAmount) ||
      totalAmount <= 0
    ) {
      return "";
    }

    const parameters = new URLSearchParams({
      pa: settings.upiId.trim(),
      pn: settings.upiPayeeName.trim(),
      am: totalAmount.toFixed(2),
      cu: "INR",
      tn: "Smart Cafe order",
    });

    return `upi://pay?${parameters.toString()}`;
  }, [
    settings.upiId,
    settings.upiPayeeName,
    totalAmount,
  ]);

  // ==========================================================
  // SELECTED LIVE TABLE
  // ==========================================================

  const selectedDineInTable = useMemo(() => {
    return suitableTables.find(
      (table) => table.id === selectedTableId,
    );
  }, [suitableTables, selectedTableId]);

  // ==========================================================
  // PARTY SIZE INPUT
  // ==========================================================

  function handlePartySizeChange(value: string) {
    if (!/^\d*$/.test(value)) {
      return;
    }

    setPartySizeInput(value);
    setSubmitError("");

    if (value === "") {
      return;
    }

    const parsedValue = Number(value);

    if (
      Number.isInteger(parsedValue) &&
      parsedValue >= MIN_PARTY_SIZE &&
      parsedValue <= MAX_PARTY_SIZE
    ) {
      setPartySize(parsedValue);
    }
  }

  function handlePartySizeBlur() {
    const parsedValue = Number(partySizeInput);

    if (
      partySizeInput === "" ||
      !Number.isInteger(parsedValue) ||
      parsedValue < MIN_PARTY_SIZE ||
      parsedValue > MAX_PARTY_SIZE
    ) {
      setPartySizeInput(String(partySize));
      return;
    }

    setPartySize(parsedValue);
    setPartySizeInput(String(parsedValue));
  }

  // ==========================================================
  // EMPTY CART
  // ==========================================================

  if (items.length === 0) {
    return (
      <main className="checkout-page checkout-page-v2">
        <section className="checkout-empty-state">
          <div className="checkout-empty-icon">
            <ShoppingBag size={36} />
          </div>

          <span className="checkout-eyebrow">
            SMART CAFE
          </span>

          <h1>Your cart is empty</h1>

          <p>
            Add your favourite food and drinks before
            proceeding to checkout.
          </p>

          <Link
            to="/menu"
            className="checkout-primary-link"
          >
            Browse Menu
            <ArrowRight size={17} />
          </Link>
        </section>
      </main>
    );
  }

  // ==========================================================
  // SUBMIT ORDER
  // ==========================================================

  function handleSubmit(
    event: FormEvent<HTMLFormElement>,
  ) {
    event.preventDefault();

    if (isSubmitting) {
      return;
    }

    setSubmitError("");

    // WAITING LOUNGE PARTY SIZE VALIDATION

    let submittedPartySize = partySize;

    if (orderType === "waiting-lounge") {
      const parsedPartySize = Number(partySizeInput);

      if (
        partySizeInput === "" ||
        !Number.isInteger(parsedPartySize) ||
        parsedPartySize < MIN_PARTY_SIZE ||
        parsedPartySize > MAX_PARTY_SIZE
      ) {
        setSubmitError(
          "Please enter a valid waiting party size between 1 and 20.",
        );

        return;
      }

      submittedPartySize = parsedPartySize;

      setPartySize(parsedPartySize);

      setPartySizeInput(
        String(parsedPartySize),
      );
    }

    setIsSubmitting(true);

    // ========================================================
    // RETRY EXISTING WAITING LOUNGE ORDER
    // ========================================================

    // Retry creates only a queue entry.
    // It must never create another order or payment.

    if (
      orderType === "waiting-lounge" &&
      pendingQueueOrder
    ) {
      try {
        const savedRetry = loadPendingQueueRetry();

        const retryPartySize =
          savedRetry?.orderId === pendingQueueOrder.id
            ? savedRetry.partySize
            : submittedPartySize;

        try {
          savePendingQueueRetry(
            pendingQueueOrder.id,
            retryPartySize,
          );
        } catch (storageError) {
          console.error(
            "Smart Cafe: Unable to persist retry information.",
            storageError,
          );
        }

        const queueEntry = addToQueue({
          customerId:
            pendingQueueOrder.customerId ??
            `guest-${pendingQueueOrder.id}`,

          orderId: pendingQueueOrder.id,

          partySize: retryPartySize,

          notifyWhenReady: true,
        });

        saveCurrentQueueEntry(queueEntry.id);

        clearPendingQueueRetry();

        setPendingQueueOrder(null);

        clearCart();

        navigate("/waiting-lounge");
        return;
      } catch (error) {
        console.error(
          "Smart Cafe: Waiting Lounge retry failed:",
          error,
        );

        setSubmitError(
          "Your original order is saved, but queue creation is still pending. Please retry. Do not create another order.",
        );

        setIsSubmitting(false);
        return;
      }
    }

    // ========================================================
    // PAYMENT METHOD VALIDATION
    // ========================================================

    if (enabledPaymentMethods.length === 0) {
      setSubmitError(
        "Online and counter payments are currently unavailable. Please contact the cafe staff.",
      );

      setIsSubmitting(false);
      return;
    }

    // TAKEAWAY VALIDATION

    if (
      orderType === "takeaway" &&
      name.trim().length < 2
    ) {
      setSubmitError(
        "Please enter your name for takeaway.",
      );

      setIsSubmitting(false);
      return;
    }

    // ========================================================
    // DINE-IN VALIDATION
    // ========================================================

    if (orderType === "dine-in") {
      if (!selectedTableId) {
        setSubmitError(
          "Please select an available table.",
        );

        setIsSubmitting(false);
        return;
      }

      const liveSelectedTable = tables.find(
        (table) => table.id === selectedTableId,
      );

      if (!liveSelectedTable) {
        setSubmitError(
          "The selected table no longer exists. Please select another table.",
        );

        setIsSubmitting(false);
        return;
      }

      if (
        liveSelectedTable.isEnabled === false ||
        liveSelectedTable.status !== "available" ||
        liveSelectedTable.orderId
      ) {
        setSubmitError(
          `Table ${liveSelectedTable.number} is no longer available. Please select another table.`,
        );

        setIsSubmitting(false);
        return;
      }

      if (liveSelectedTable.capacity < partySize) {
        setSubmitError(
          "The selected table is too small for your group.",
        );

        setIsSubmitting(false);
        return;
      }
    }

    // ========================================================
    // CUSTOMER NAME
    // ========================================================

    const customerName =
      orderType === "takeaway"
        ? name.trim()
        : orderType === "dine-in"
          ? "Dine-In Guest"
          : "Waiting Lounge Guest";

    // ========================================================
    // CREATE ORDER
    // ========================================================

    let order;

    try {
      order = createOrder({
        customerId: profile?.id,

        customer: {
          name: customerName,

          phone:
            orderType === "takeaway"
              ? phone.trim() || undefined
              : undefined,

          email:
            orderType === "takeaway"
              ? email.trim() || undefined
              : undefined,
        },

        items,
        type: orderType,

        // Always submit the currently enabled method.
        paymentMethod: effectivePaymentMethod,

        orderNotes:
          orderNotes.trim() || undefined,

        tableId:
          orderType === "dine-in"
            ? selectedTableId
            : undefined,
      });
    } catch (error) {
      console.error(
        "Smart Cafe: Order creation failed:",
        error,
      );

      const message =
        error instanceof Error
          ? error.message
          : "Unable to place your order. Please try again.";

      setSubmitError(message);
      setIsSubmitting(false);
      return;
    }

    // ORDER CREATION SAFETY

    if (!order) {
      setSubmitError(
        "The order could not be created. Please try again.",
      );

      setIsSubmitting(false);
      return;
    }

    // ========================================================
    // WAITING LOUNGE QUEUE
    // ========================================================

    if (orderType === "waiting-lounge") {
      setPendingQueueOrder(order);

      try {
        savePendingQueueRetry(
          order.id,
          submittedPartySize,
        );
      } catch (storageError) {
        console.error(
          "Smart Cafe: Unable to persist pending queue retry.",
          storageError,
        );
      }

      try {
        const queueEntry = addToQueue({
          customerId:
            order.customerId ?? `guest-${order.id}`,

          orderId: order.id,

          partySize: submittedPartySize,

          notifyWhenReady: true,
        });

        saveCurrentQueueEntry(queueEntry.id);

        clearPendingQueueRetry();

        setPendingQueueOrder(null);
      } catch (error) {
        console.error(
          "Smart Cafe: Unable to create Waiting Lounge queue entry.",
          error,
        );

        setSubmitError(
          "Your order was created, but queue creation failed. Please click Retry Queue Creation to reuse your original order.",
        );

        setIsSubmitting(false);
        return;
      }
    }

    // ========================================================
    // SUCCESS
    // ========================================================

    clearCart();

    if (orderType === "waiting-lounge") {
      navigate("/waiting-lounge");
      return;
    }

    navigate(`/order-success/${order.id}`);
  }

  // ==========================================================
  // UI
  // ==========================================================

  return (
    <main className="checkout-page checkout-page-v2">

      {/* PAGE HEADER */}

      <header className="checkout-page-header">
        <Link
          to="/cart"
          className="checkout-back-link"
        >
          <ArrowLeft size={16} />
          Back to Cart
        </Link>

        <div className="checkout-title-row">
          <div>
            <span className="checkout-eyebrow">
              SMART CAFE / FINAL STEP
            </span>

            <h1>Complete Your Order</h1>

            <p>
              Choose how you would like to enjoy your food.
            </p>
          </div>

          <div className="checkout-header-icon">
            <ShoppingBag size={25} />
          </div>
        </div>

        <div className="checkout-progress">
          <div className="checkout-progress-step completed">
            <span>
              <CheckCircle2 size={15} />
            </span>
            <small>Cart</small>
          </div>

          <div className="checkout-progress-line active" />

          <div className="checkout-progress-step current">
            <span>2</span>
            <small>Checkout</small>
          </div>

          <div className="checkout-progress-line" />

          <div className="checkout-progress-step">
            <span>3</span>
            <small>Confirmation</small>
          </div>
        </div>
      </header>

      {/* ERROR */}

      {submitError && (
        <div
          className="checkout-error"
          role="alert"
        >
          <div>
            <strong>
              {pendingQueueOrder
                ? "Queue creation needs retry"
                : "Unable to place order"}
            </strong>

            <p>{submitError}</p>
          </div>

          {!pendingQueueOrder &&
            orderType === "dine-in" && (
              <button
                type="button"
                onClick={() => {
                  setSubmitError("");
                  setOrderType("waiting-lounge");
                }}
              >
                Switch to Waiting Lounge
              </button>
            )}
        </div>
      )}

      {/* CHECKOUT FORM */}

      <form
        className="checkout-layout"
        onSubmit={handleSubmit}
      >
        <div className="checkout-main-column">

          {/* ORDER TYPE */}

          <section className="checkout-card">
            <div className="checkout-card-heading">
              <span className="checkout-step-number">
                01
              </span>

              <div>
                <h2>
                  How would you like your order?
                </h2>

                <p>
                  Select your preferred dining experience.
                </p>
              </div>
            </div>

            <div className="checkout-order-types">

              <label
                className={
                  "checkout-choice-card " +
                  (orderType === "dine-in" ? "selected" : "")
                }
              >
                <input
                  type="radio"
                  name="orderType"
                  value="dine-in"
                  checked={orderType === "dine-in"}
                  disabled={Boolean(pendingQueueOrder)}
                  onChange={() => {
                    setSubmitError("");
                    setOrderType("dine-in");
                  }}
                />

                <span className="checkout-choice-icon">
                  <Utensils size={23} />
                </span>

                <span className="checkout-choice-copy">
                  <strong>Dine In</strong>
                  <small>
                    Enjoy your meal at the cafe
                  </small>
                </span>

                <span className="checkout-choice-check">
                  <CheckCircle2 size={18} />
                </span>
              </label>

              <label
                className={
                  "checkout-choice-card " +
                  (orderType === "waiting-lounge" ? "selected" : "")
                }
              >
                <input
                  type="radio"
                  name="orderType"
                  value="waiting-lounge"
                  checked={orderType === "waiting-lounge"}
                  disabled={Boolean(pendingQueueOrder)}
                  onChange={() => {
                    setSubmitError("");
                    setOrderType("waiting-lounge");
                  }}
                />

                <span className="checkout-choice-icon">
                  <Clock3 size={23} />
                </span>

                <span className="checkout-choice-copy">
                  <strong>Waiting Lounge</strong>
                  <small>
                    Join the queue while you wait
                  </small>
                </span>

                <span className="checkout-choice-check">
                  <CheckCircle2 size={18} />
                </span>
              </label>

              <label
                className={
                  "checkout-choice-card " +
                  (orderType === "takeaway" ? "selected" : "")
                }
              >
                <input
                  type="radio"
                  name="orderType"
                  value="takeaway"
                  checked={orderType === "takeaway"}
                  disabled={Boolean(pendingQueueOrder)}
                  onChange={() => {
                    setSubmitError("");
                    setOrderType("takeaway");
                  }}
                />

                <span className="checkout-choice-icon">
                  <ShoppingBag size={23} />
                </span>

                <span className="checkout-choice-copy">
                  <strong>Takeaway</strong>
                  <small>
                    Collect your order from us
                  </small>
                </span>

                <span className="checkout-choice-check">
                  <CheckCircle2 size={18} />
                </span>
              </label>

            </div>
          </section>

          {/* DINE-IN TABLE SELECTION */}

          {orderType === "dine-in" && (
            <section className="checkout-card">
              <div className="checkout-card-heading">
                <span className="checkout-step-number">
                  02
                </span>

                <div>
                  <h2>Choose your table</h2>

                  <p>
                    Select an available table for your group.
                  </p>
                </div>
              </div>

              {suitableTables.length === 0 ? (
                <div className="checkout-no-tables">
                  <div className="checkout-notice-icon">
                    <Clock3 size={22} />
                  </div>

                  <div>
                    <strong>
                      No suitable table available
                    </strong>

                    <p>
                      There are currently no available tables
                      with enough capacity for your group.
                      You can join the Waiting Lounge instead.
                    </p>

                    <button
                      type="button"
                      onClick={() => {
                        setSubmitError("");
                        setOrderType("waiting-lounge");
                      }}
                    >
                      Join Waiting Lounge
                      <ArrowRight size={16} />
                    </button>
                  </div>
                </div>
              ) : (
                <div className="checkout-table-grid">
                  {suitableTables.map((table) => (
                    <label
                      key={table.id}
                      className={
                        "checkout-table-card " +
                        (selectedTableId === table.id
                          ? "selected"
                          : "")
                      }
                    >
                      <input
                        type="radio"
                        name="selectedTable"
                        value={table.id}
                        checked={selectedTableId === table.id}
                        onChange={() => {
                          setSelectedTableId(table.id);
                          setSubmitError("");
                        }}
                      />

                      <span className="checkout-table-icon">
                        <MapPin size={20} />
                      </span>

                      <span className="checkout-table-details">
                        <strong>
                          Table {table.number}
                        </strong>

                        <small>
                          Seats {table.capacity} people
                        </small>

                        {selectedTable?.id === table.id && (
                          <small className="checkout-qr-label">
                            QR-selected table
                          </small>
                        )}
                      </span>

                      <span className="checkout-table-radio" />
                    </label>
                  ))}
                </div>
              )}
            </section>
          )}

          {/* TAKEAWAY CUSTOMER DETAILS */}

          {orderType === "takeaway" && (
            <section className="checkout-card">
              <div className="checkout-card-heading">
                <span className="checkout-step-number">
                  02
                </span>

                <div>
                  <h2>Customer details</h2>

                  <p>
                    Tell us who will collect this order.
                  </p>
                </div>
              </div>

              <div className="checkout-fields-grid">

                <div className="checkout-field full-width">
                  <label htmlFor="customer-name">
                    Full name <span>Required</span>
                  </label>

                  <div className="checkout-input-wrap">
                    <UserRound size={17} />

                    <input
                      id="customer-name"
                      type="text"
                      value={name}
                      onChange={(event) => {
                        setName(event.target.value);
                        setSubmitError("");
                      }}
                      placeholder="Enter your name"
                      required
                    />
                  </div>
                </div>

                <div className="checkout-field">
                  <label htmlFor="customer-phone">
                    Phone number <span>Optional</span>
                  </label>

                  <input
                    id="customer-phone"
                    type="tel"
                    value={phone}
                    onChange={(event) =>
                      setPhone(event.target.value)
                    }
                    placeholder="Enter phone number"
                  />
                </div>

                <div className="checkout-field">
                  <label htmlFor="customer-email">
                    Email address <span>Optional</span>
                  </label>

                  <input
                    id="customer-email"
                    type="email"
                    value={email}
                    onChange={(event) =>
                      setEmail(event.target.value)
                    }
                    placeholder="Enter email address"
                  />
                </div>

              </div>
            </section>
          )}

          {/* WAITING LOUNGE PARTY SIZE */}

          {orderType === "waiting-lounge" && (
            <section className="checkout-card">
              <div className="checkout-card-heading">
                <span className="checkout-step-number">
                  02
                </span>

                <div>
                  <h2>Waiting Lounge details</h2>

                  <p>
                    Tell us how many people are in your group.
                  </p>
                </div>
              </div>

              <div className="checkout-party-control">
                <div>
                  <strong>Number of people</strong>

                  <small>
                    Choose between 1 and 20 people.
                  </small>
                </div>

                <input
                  id="party-size"
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  autoComplete="off"
                  value={partySizeInput}
                  disabled={Boolean(pendingQueueOrder)}
                  onChange={(event) =>
                    handlePartySizeChange(event.target.value)
                  }
                  onBlur={handlePartySizeBlur}
                  aria-label="Number of people"
                  aria-describedby="party-size-help"
                />
              </div>

              <small
                id="party-size-help"
                className="checkout-party-help"
              >
                {pendingQueueOrder
                  ? "Your original order is saved. Retry queue creation using the same party size."
                  : "Enter a whole number from 1 to 20."}
              </small>
            </section>
          )}

          {/* PAYMENT METHOD */}

          <section className="checkout-card">
            <div className="checkout-card-heading">
              <span className="checkout-step-number">
                03
              </span>

              <div>
                <h2>Payment method</h2>

                <p>
                  Choose an available payment option.
                </p>
              </div>
            </div>

            {enabledPaymentMethods.length === 0 ? (
              <div
                className="checkout-error"
                role="status"
              >
                <strong>No payment methods available</strong>

                <p>
                  All payment methods are currently disabled.
                  Please contact cafe staff or ask an
                  administrator to enable a payment method.
                </p>
              </div>
            ) : (
              <div className="checkout-payment-options">

                {settings.upiPaymentsEnabled && (
                  <label
                    className={
                      "checkout-payment-card " +
                      (effectivePaymentMethod === "upi"
                        ? "selected"
                        : "")
                    }
                  >
                    <input
                      type="radio"
                      name="paymentMethod"
                      value="upi"
                      checked={effectivePaymentMethod === "upi"}
                      onChange={() => {
                        setPaymentMethod("upi");
                        setSubmitError("");
                      }}
                    />

                    <span className="checkout-payment-icon">
                      <Wallet size={21} />
                    </span>

                    <span>
                      <strong>UPI</strong>
                      <small>
                        Scan QR and pay using your UPI app
                      </small>
                    </span>

                    <span className="checkout-payment-check">
                      <CheckCircle2 size={18} />
                    </span>
                  </label>
                )}

                {settings.cardPaymentsEnabled && (
                  <label
                    className={
                      "checkout-payment-card " +
                      (effectivePaymentMethod === "card"
                        ? "selected"
                        : "")
                    }
                  >
                    <input
                      type="radio"
                      name="paymentMethod"
                      value="card"
                      checked={effectivePaymentMethod === "card"}
                      onChange={() => {
                        setPaymentMethod("card");
                        setSubmitError("");
                      }}
                    />

                    <span className="checkout-payment-icon">
                      <CreditCard size={21} />
                    </span>

                    <span>
                      <strong>Card</strong>
                      <small>
                        Development simulation — not live payment
                      </small>
                    </span>

                    <span className="checkout-payment-check">
                      <CheckCircle2 size={18} />
                    </span>
                  </label>
                )}

                {settings.counterPaymentsEnabled && (
                  <label
                    className={
                      "checkout-payment-card " +
                      (effectivePaymentMethod === "counter"
                        ? "selected"
                        : "")
                    }
                  >
                    <input
                      type="radio"
                      name="paymentMethod"
                      value="counter"
                      checked={effectivePaymentMethod === "counter"}
                      onChange={() => {
                        setPaymentMethod("counter");
                        setSubmitError("");
                      }}
                    />

                    <span className="checkout-payment-icon">
                      <Utensils size={21} />
                    </span>

                    <span>
                      <strong>Pay at Counter</strong>
                      <small>
                        Staff confirms payment after receipt
                      </small>
                    </span>

                    <span className="checkout-payment-check">
                      <CheckCircle2 size={18} />
                    </span>
                  </label>
                )}

              </div>
            )}

            {effectivePaymentMethod === "card" &&
              enabledPaymentMethods.includes("card") && (
                <p className="checkout-party-help">
                  Card payments are not yet connected to a live
                  payment gateway. No card payment is collected.
                </p>
              )}

            {/* UPI PAYMENT QR */}

            {effectivePaymentMethod === "upi" &&
              enabledPaymentMethods.includes("upi") && (
                <div className="checkout-upi-panel">
                  <h3>{settings.paymentDisplayName}</h3>

                  <p>
                    {settings.paymentInstructions}
                  </p>

                  <div className="checkout-upi-amount">
                    <span>Amount to pay</span>

                    <strong>
                      {formatCurrency(totalAmount)}
                    </strong>
                  </div>

                  <div className="checkout-upi-qr">
                    {settings.upiQrImage ? (
                      <img
                        src={settings.upiQrImage}
                        alt="Restaurant UPI payment QR"
                      />
                    ) : upiPaymentUri ? (
                      <QRCodeSVG
                        value={upiPaymentUri}
                        size={220}
                        level="M"
                        includeMargin
                      />
                    ) : (
                      <p>
                        UPI payment details are not configured
                        correctly. Please contact cafe staff.
                      </p>
                    )}
                  </div>

                  {/* Uploaded QR may not contain the checkout amount. */}

                  {settings.upiQrImage && (
                    <p className="checkout-upi-warning">
                      If the uploaded QR does not automatically
                      fill the payment amount, enter the exact
                      amount displayed above.
                    </p>
                  )}

                  <p className="checkout-upi-recipient">
                    Pay to: <strong>{settings.upiPayeeName}</strong>
                  </p>

                  {settings.upiId && (
                    <p className="checkout-upi-id">
                      UPI ID: {settings.upiId}
                    </p>
                  )}

                  {!settings.upiQrImage && upiPaymentUri && (
                    <a
                      className="checkout-upi-open"
                      href={upiPaymentUri}
                    >
                      Open UPI App
                    </a>
                  )}

                  <p className="checkout-upi-warning">
                    After paying, show your payment receipt to
                    cafe staff. Scanning this QR does not
                    automatically verify or confirm payment.
                  </p>
                </div>
              )}
          </section>

          {/* ORDER NOTES */}

          <section className="checkout-card">
            <div className="checkout-card-heading">
              <span className="checkout-step-number">
                04
              </span>

              <div>
                <h2>Additional instructions</h2>

                <p>
                  Anything else our team should know?
                </p>
              </div>
            </div>

            <div className="checkout-field">
              <label htmlFor="checkout-order-notes">
                Order notes <span>Optional</span>
              </label>

              <textarea
                id="checkout-order-notes"
                value={orderNotes}
                onChange={(event) =>
                  setOrderNotes(event.target.value)
                }
                placeholder="Add any special instructions for your order..."
                rows={4}
              />
            </div>
          </section>

        </div>

        {/* ORDER SUMMARY */}

        <aside className="checkout-summary">

          <div className="checkout-summary-heading">
            <span>FINAL REVIEW</span>

            <h2>Your order</h2>

            <p>
              {items.length} different{" "}
              {items.length === 1 ? "item" : "items"} selected
            </p>
          </div>

          <div className="checkout-summary-items">
            {items.map((item) => (
              <div
                key={item.cartItemId}
                className="checkout-summary-item"
              >
                <div className="checkout-summary-product">
                  <strong>
                    {item.name} × {item.quantity}
                  </strong>

                  {item.customizations.length > 0 && (
                    <small>
                      {item.customizations
                        .map(
                          (customization) => customization.name,
                        )
                        .join(", ")}
                    </small>
                  )}

                  {item.specialInstructions && (
                    <small>
                      Note: {item.specialInstructions}
                    </small>
                  )}
                </div>

                <strong className="checkout-summary-price">
                  {formatCurrency(
                    item.unitPrice * item.quantity,
                  )}
                </strong>
              </div>
            ))}
          </div>

          <div className="checkout-summary-divider" />

          <div className="checkout-summary-details">

            {orderType === "dine-in" &&
              selectedDineInTable && (
                <div className="checkout-summary-detail">
                  <span>Selected table</span>

                  <strong>
                    Table {selectedDineInTable.number}
                  </strong>
                </div>
              )}

            {orderType === "waiting-lounge" && (
              <div className="checkout-summary-detail">
                <span>Waiting people</span>

                <strong>{partySize}</strong>
              </div>
            )}

            <div className="checkout-summary-detail">
              <span>Order type</span>

              <strong>
                {orderType === "dine-in" && "Dine In"}
                {orderType === "waiting-lounge" && "Waiting Lounge"}
                {orderType === "takeaway" && "Takeaway"}
              </strong>
            </div>

            <div className="checkout-summary-detail">
              <span>Payment</span>

              <strong>
                {effectivePaymentMethod === "upi" && "UPI"}
                {effectivePaymentMethod === "card" && "Card"}
                {effectivePaymentMethod === "counter" &&
                  "Pay at Counter"}
              </strong>
            </div>

          </div>

          <div className="checkout-summary-divider" />

          {/* PRICE BREAKDOWN */}

          <div className="checkout-price-row">
            <span>Subtotal</span>

            <strong>
              {formatCurrency(subtotal)}
            </strong>
          </div>

          <div className="checkout-price-row">
            <span>Tax ({gstRate}%)</span>

            <strong>
              {formatCurrency(taxAmount)}
            </strong>
          </div>

          <div className="checkout-grand-total">
            <span>Total payable</span>

            <strong>
              {formatCurrency(totalAmount)}
            </strong>
          </div>

          <p className="checkout-tax-caption">
            Includes applicable tax calculated for this order.
          </p>

          {/* SUBMIT BUTTON */}

          <button
            type="submit"
            className="checkout-submit-button"
            disabled={
              isSubmitting ||
              (
                !pendingQueueOrder &&
                enabledPaymentMethods.length === 0
              ) ||
              (
                orderType === "dine-in" &&
                suitableTables.length === 0
              )
            }
          >
            {isSubmitting ? (
              "Placing Order..."
            ) : pendingQueueOrder ? (
              <>
                Retry Queue Creation
                <ArrowRight size={18} />
              </>
            ) : (
              <>
                Place Order
                <ArrowRight size={18} />
              </>
            )}
          </button>

          <div className="checkout-summary-footnote">
            <CheckCircle2 size={15} />

            <span>
              Review your details before placing your order.
            </span>
          </div>

          <Link
            to="/cart"
            className="checkout-edit-cart"
          >
            <ArrowLeft size={14} />
            Return to cart
          </Link>

        </aside>

      </form>
    </main>
  );
}
