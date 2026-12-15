
import {
  useEffect,
  useMemo,
  useState,
  type FormEvent,
} from "react";

import {
  ArrowLeft,
  ArrowRight,
  BedDouble,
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
  useSearchParams,
} from "react-router-dom";

import { useCart } from "../../context/CartContext";
import { useOrder } from "../../context/OrderContext";
import { useTable } from "../../context/TableContext";
import { useQueue } from "../../context/QueueContext";
import { useCustomer } from "../../context/CustomerContext";
import { useSettings } from "../../context/SettingsContext";
import { useAuth } from "../../context/AuthContext";
import { getLodgeRoomById } from "../../services/roomFirestore";
import { useReservation } from "../../context/ReservationContext";

import { QRCodeSVG } from "qrcode.react";

import type {
  Order,
  OrderType,
  PaymentMethod,
} from "../../types/Order";

import { formatCurrency } from "../../utils/formatCurrency";
import {
  hasTakeawayQrQueryParam,
  useTakeawayQrSession,
} from "../../utils/takeawayQrSession";
import {
  clearRoomQrSession,
  useRoomQrSession,
} from "../../utils/roomQrSession";
import { getStoreAvailabilityStatus } from "../../utils/storeHours";
import StoreClosedBanner from "../../components/customer/StoreClosedBanner";
import {
  buildOrderMoreUrl,
  readReplacementParams,
} from "../../utils/addToOrderUrl";
import {
  CUSTOMER_BROWSER_DATA_TTL_MS,
  writeExpiringBrowserValue,
} from "../../utils/browserSessionTtl";

import "./CheckoutPage.css";

// ============================================================
// SMART CAFE - CUSTOMER CHECKOUT
// Phase 36 - Same-Order Additional Items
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
  expiresAt?: number;
}

// ============================================================
// WAITING LOUNGE RETRY STORAGE
// ============================================================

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

    const expiresAt = (parsed as PendingQueueRetry).expiresAt;
    if (typeof expiresAt !== "number" || Date.now() > expiresAt) {
      localStorage.removeItem(PENDING_QUEUE_RETRY_KEY);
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
      expiresAt,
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
      expiresAt: Date.now() + CUSTOMER_BROWSER_DATA_TTL_MS,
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
  writeExpiringBrowserValue(CURRENT_QUEUE_ENTRY_KEY, queueEntryId);
}

// ============================================================
// COMPONENT
// ============================================================

export default function CheckoutPage() {
  const navigate = useNavigate();

  // Firebase anonymous authentication for customer checkout.
  const { continueAsGuest } = useAuth();

  // Read the original order ID from the URL.
  // Example: /checkout?addToOrder=SC1001

  const [searchParams] = useSearchParams();

  const addToOrderId = searchParams.get("addToOrder");
  const replacementParams = useMemo(
    () => readReplacementParams(searchParams),
    [searchParams],
  );

  const isAddToOrderMode = Boolean(addToOrderId);
  const isReplacementMode = Boolean(
    isAddToOrderMode &&
      (replacementParams.replaceName ||
        replacementParams.replaceIndex !== null),
  );
  const [useCancelledCredit, setUseCancelledCredit] = useState(true);

  // ==========================================================
  // CART
  // ==========================================================

  const {
    items,
    subtotal,
    clearCart,
  } = useCart();

  // ==========================================================
  // ORDER
  // ==========================================================

  const {
    createOrder,
    addItemsToOrder,
    submitPaymentReference,
    orders,
  } = useOrder();

  // Find the original order.

  const existingOrder = isAddToOrderMode
    ? orders.find((order) => order.id === addToOrderId)
    : undefined;

  // ==========================================================
  // CUSTOMER
  // ==========================================================

  const { profile } = useCustomer();

  // ==========================================================
  // QUEUE
  // ==========================================================

  const { addToQueue } = useQueue();

  // ==========================================================
  // TABLE
  // ==========================================================

  const {
    selectedTable,
    tables,
    isQrTableLocked,
    isResolvingQrTable,
    scannedQrToken,
    qrMatchedTable,
    qrTableIssue,
  } = useTable();

  const { reservations } = useReservation();

  // A QR URL or scanned QR session must never fall back to manual table selection.
  const hasQrTableParam = searchParams.has("table");

  const isQrTableFlow =
    isQrTableLocked ||
    hasQrTableParam ||
    isResolvingQrTable ||
    Boolean(scannedQrToken);

  const { isTakeawayQrLocked, clearTakeawayQr } = useTakeawayQrSession();
  const hasTakeawayQrParam = hasTakeawayQrQueryParam(searchParams.toString());
  const isTakeawayQrFlow =
    !isQrTableFlow &&
    !isAddToOrderMode &&
    (isTakeawayQrLocked || hasTakeawayQrParam);

  const roomQrSession = useRoomQrSession();
  const isRoomQrFlow =
    !isQrTableFlow &&
    !isTakeawayQrFlow &&
    !isAddToOrderMode &&
    Boolean(roomQrSession?.roomId && roomQrSession?.roomServiceName);

  // In Order More mode, use the original order's table.
  // Do not select or assign another table.

  const existingOrderTable = existingOrder?.tableId
    ? tables.find(
        (table) => table.id === existingOrder.tableId,
      )
    : undefined;

  // ==========================================================
  // SETTINGS
  // ==========================================================

  const { settings } = useSettings();
  const storeAvailability = getStoreAvailabilityStatus(settings);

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
  // PAYMENT METHODS AVAILABLE FOR THIS CHECKOUT
  // ==========================================================

  // Additional batches currently support manual verification
  // for UPI and counter payments only.
  //
  // Card remains available for normal checkout, but is hidden
  // when adding items to an existing order.

  // Card payments are hidden until a real payment gateway
// is integrated. UPI and counter payments remain available
// when enabled in Admin Settings.
const selectablePaymentMethods = useMemo<PaymentMethod[]>(() => {
  return enabledPaymentMethods.filter(
    (method) => method !== "card",
  );
}, [enabledPaymentMethods]);

  // ==========================================================
  // RESTORE SAVED WAITING LOUNGE RETRY
  // ==========================================================

  const [restoredQueueRetry] = useState(() => {
    const savedRetry = loadPendingQueueRetry();

    if (!savedRetry) {
      return null;
    }

    const savedOrder = orders.find(
      (order) => order.id === savedRetry.orderId,
    );

    if (
      !savedOrder ||
      savedOrder.type !== "waiting-lounge"
    ) {
      return null;
    }

    return {
      order: savedOrder,
      partySize: savedRetry.partySize,
    };
  });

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

  const [orderTypeState, setOrderType] =
    useState<OrderType>(() =>
      restoredQueueRetry
        ? "waiting-lounge"
        : "dine-in",
    );

  const requestedReservationId = replacementParams.reservationId?.trim() || "";
  const isReservationLockedFlow = Boolean(
    requestedReservationId && !isAddToOrderMode && !isQrTableFlow && !isRoomQrFlow,
  );
  const requestedReservationObj = useMemo(
    () =>
      requestedReservationId
        ? reservations.find((r) => r.id === requestedReservationId)
        : undefined,
    [reservations, requestedReservationId],
  );

  // When a customer scans a table QR code or continues a reservation, lock checkout strictly to Dine-In.
  // When a customer scans a Partner Lodge Room QR code, lock checkout strictly to Room Service.
  // When a customer scans the takeaway QR code, lock checkout strictly to Takeaway.
  const orderType: OrderType = useMemo(() => {
    if ((isQrTableFlow || isReservationLockedFlow) && !isAddToOrderMode) {
      return "dine-in";
    }
    if (isRoomQrFlow && !isAddToOrderMode) {
      return "room-service";
    }
    if (isTakeawayQrFlow && !isAddToOrderMode) {
      return "takeaway";
    }
    const isEnabled = (type: OrderType) =>
      type === "dine-in"
        ? settings.dineInEnabled
        : type === "waiting-lounge"
          ? settings.waitingLoungeEnabled
          : settings.takeawayEnabled;
    if (isEnabled(orderTypeState)) return orderTypeState;
    if (settings.dineInEnabled) return "dine-in";
    if (settings.waitingLoungeEnabled) return "waiting-lounge";
    if (settings.takeawayEnabled) return "takeaway";
    return orderTypeState;
  }, [
    isQrTableFlow,
    isReservationLockedFlow,
    isRoomQrFlow,
    isAddToOrderMode,
    isTakeawayQrFlow,
    orderTypeState,
    settings.dineInEnabled,
    settings.waitingLoungeEnabled,
    settings.takeawayEnabled,
  ]);

  // Service choice when a Dine-In guest adds extra items ("Serve at Table" vs "Takeaway Parcel")
  const [batchServiceType, setBatchServiceType] = useState<
    "dine-in" | "takeaway"
  >("dine-in");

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

  const [selectedTableIdState, setSelectedTableId] =
    useState<string | undefined>(
      () => selectedTable?.id,
    );

  // ==========================================================
  // PAYMENT
  // ==========================================================

  const [paymentMethod, setPaymentMethod] =
    useState<PaymentMethod>("counter");
  const [upiTransactionReference, setUpiTransactionReference] = useState("");

  // Use only payment methods supported by the current mode.

  const effectivePaymentMethod: PaymentMethod =
    selectablePaymentMethods.includes(paymentMethod)
      ? paymentMethod
      : selectablePaymentMethods[0] ?? "counter";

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
  useState<Order | null>(
    () => restoredQueueRetry?.order ?? null,
  );

  // ==========================================================
  // EXISTING ORDER VALIDATION
  // ==========================================================

  const isExistingOrderValid =
    !isAddToOrderMode ||
    Boolean(
      existingOrder &&
      existingOrder.status !== "completed" &&
      existingOrder.status !== "cancelled",
    );

  // ==========================================================
  // RESERVATION ADVANCE CREDIT CLAIMING
  // ==========================================================

  const [claimSelection, setClaimSelection] = useState<string>(() =>
    requestedReservationId || "auto",
  );

  const eligibleReservations = useMemo(() => {
    if (isAddToOrderMode) return [];

    return reservations.filter(
      (reservation) =>
        !reservation.orderId &&
        ["pending", "confirmed", "waiting", "checked-in"].includes(
          reservation.status,
        ) &&
        ((reservation.payment?.amountPaid ?? 0) > 0 ||
          reservation.status === "checked-in" ||
          (Boolean(requestedReservationId) &&
            reservation.id === requestedReservationId)),
    );
  }, [reservations, isAddToOrderMode, requestedReservationId]);

  const claimedReservation = useMemo(() => {
    if (
      isAddToOrderMode ||
      orderType !== "dine-in" ||
      eligibleReservations.length === 0
    ) {
      return undefined;
    }

    if (isReservationLockedFlow) {
      return eligibleReservations.find(
        (reservation) => reservation.id === requestedReservationId,
      );
    }

    if (claimSelection === "none") {
      return undefined;
    }

    if (claimSelection === "auto") {
      if (isQrTableFlow) {
        const targetQrTableId = selectedTable?.id ?? qrMatchedTable?.id;

        if (!targetQrTableId) {
          return undefined;
        }

        return eligibleReservations.find(
          (reservation) => reservation.tableId === targetQrTableId,
        );
      }

      return eligibleReservations[0];
    }

    return (
      eligibleReservations.find(
        (reservation) => reservation.id === claimSelection,
      ) ?? eligibleReservations[0]
    );
  }, [
    isAddToOrderMode,
    orderType,
    eligibleReservations,
    isReservationLockedFlow,
    requestedReservationId,
    claimSelection,
    isQrTableFlow,
    selectedTable,
    qrMatchedTable,
  ]);

  const reservedTableForClaim = useMemo(() => {
    if (!claimedReservation) {
      return null;
    }

    const match = tables.find(
      (table) => table.id === claimedReservation.tableId,
    );

    if (
      !match ||
      match.isEnabled === false ||
      match.orderId ||
      (match.status !== "available" && match.status !== "reserved")
    ) {
      return null;
    }

    return match;
  }, [claimedReservation, tables]);

  const effectiveQrTable = useMemo(() => {
    if (isQrTableLocked && selectedTable) {
      return selectedTable;
    }

    if (
      qrMatchedTable &&
      qrMatchedTable.isEnabled !== false &&
      qrMatchedTable.status === "reserved" &&
      !qrMatchedTable.orderId &&
      claimedReservation?.tableId === qrMatchedTable.id
    ) {
      return qrMatchedTable;
    }

    return null;
  }, [isQrTableLocked, selectedTable, qrMatchedTable, claimedReservation]);

  // ==========================================================
  // SUITABLE TABLES
  // ==========================================================

  const suitableTables = useMemo(() => {
    return tables.filter((table) => {
      const isReservedClaimTable =
        claimedReservation?.tableId === table.id &&
        table.status === "reserved";

      return (
        table.isEnabled !== false &&
        (table.status === "available" || isReservedClaimTable) &&
        !table.orderId &&
        (isReservedClaimTable || table.capacity >= partySize)
      );
    });
  }, [tables, partySize, claimedReservation]);

  // ==========================================================
  // DERIVED SELECTED TABLE
  // ==========================================================

// QR selection and locked reservation links always take priority over manual selection.
// Claimed reservation locks to its reserved table when present.
const selectedTableId = isQrTableFlow
  ? effectiveQrTable?.id
  : isReservationLockedFlow
    ? reservedTableForClaim?.id
    : claimedReservation &&
        suitableTables.some(
          (table) => table.id === claimedReservation.tableId,
        )
      ? claimedReservation.tableId
      : suitableTables.some(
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
  // GST & RESERVATION CREDIT CALCULATIONS
  // ==========================================================

  const gstRate = Math.max(
    0,
    Math.min(100, Number(settings.gstRate) || 0),
  );

  const taxAmount = useMemo(
    () => subtotal * (gstRate / 100),
    [subtotal, gstRate],
  );

  const rawTotalAmount = Math.round((subtotal + taxAmount) * 100) / 100;

  const claimedReservationCredit = claimedReservation
    ? Math.min(
        rawTotalAmount,
        Math.max(0, Number(claimedReservation.payment?.amountPaid) || 0),
      )
    : 0;

  const availableCancelledCredit =
    isAddToOrderMode && existingOrder
      ? Math.max(0, Number(existingOrder.eligibleRefundAmount ?? 0))
      : 0;

  const cancelledCreditApplied =
    isAddToOrderMode && useCancelledCredit && availableCancelledCredit > 0
      ? Math.round(Math.min(rawTotalAmount, availableCancelledCredit) * 100) /
        100
      : 0;

  const totalAmount = Math.max(
    0,
    Math.round(
      (rawTotalAmount - claimedReservationCredit - cancelledCreditApplied) *
        100,
    ) / 100,
  );

  const existingPendingBalance = useMemo(() => {
    if (!isAddToOrderMode || !existingOrder) return 0;
    const origDue =
      existingOrder.paymentStatus === "pending"
        ? Math.max(0, Number(existingOrder.totalAmount) || 0)
        : 0;
    const batchDue = (existingOrder.additionalBatches ?? [])
      .filter((b) => b.status !== "cancelled" && b.paymentStatus !== "paid")
      .reduce((sum, b) => sum + Math.max(0, Number(b.totalAmount) || 0), 0);
    return Math.round((origDue + batchDue) * 100) / 100;
  }, [isAddToOrderMode, existingOrder]);

  const existingOrderCombinedTotal = useMemo(() => {
    if (!isAddToOrderMode || !existingOrder) return 0;
    const activeBatchTotal = (existingOrder.additionalBatches ?? [])
      .filter((b) => b.status !== "cancelled")
      .reduce((sum, b) => sum + Math.max(0, Number(b.totalAmount) || 0), 0);
    return (
      Math.round(
        ((Number(existingOrder.totalAmount) || 0) + activeBatchTotal) * 100,
      ) / 100
    );
  }, [isAddToOrderMode, existingOrder]);

  const combinedPayableAmount = isAddToOrderMode
    ? Math.round((existingPendingBalance + totalAmount) * 100) / 100
    : totalAmount;

  const combinedGrandTotalPreview = isAddToOrderMode
    ? Math.round((existingOrderCombinedTotal + totalAmount) * 100) / 100
    : totalAmount;

  // ==========================================================
  // UPI PAYMENT URI
  // ==========================================================

  const upiPaymentUri = useMemo(() => {
    const validUpiId =
      /^[A-Za-z0-9._-]{2,100}@[A-Za-z0-9.-]{2,64}$/.test(
        settings.upiId.trim(),
      );

    if (
      !validUpiId ||
      !Number.isFinite(combinedPayableAmount) ||
      combinedPayableAmount <= 0
    ) {
      return "";
    }

    const parameters = new URLSearchParams({
      pa: settings.upiId.trim(),
      pn: settings.upiPayeeName.trim(),
      am: combinedPayableAmount.toFixed(2),
      cu: "INR",
      tn: isAddToOrderMode
        ? `Order ${addToOrderId}`
        : "Smart Cafe order",
    });

    return `upi://pay?${parameters.toString()}`;
  }, [
    settings.upiId,
    settings.upiPayeeName,
    combinedPayableAmount,
    isAddToOrderMode,
    addToOrderId,
  ]);

  // ==========================================================
  // SELECTED LIVE TABLE
  // ==========================================================

  const selectedDineInTable = useMemo(() => {
    const pool =
      isQrTableFlow || isReservationLockedFlow ? tables : suitableTables;

    return pool.find(
      (table) => table.id === selectedTableId,
    );
  }, [
    isQrTableFlow,
    isReservationLockedFlow,
    tables,
    suitableTables,
    selectedTableId,
  ]);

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
            {settings.restaurantName.toUpperCase()}
          </span>

          <h1>Your cart is empty</h1>

          <p>
            Add your favourite food and drinks before
            proceeding to checkout.
          </p>

          <Link
            to={
              isAddToOrderMode || isReservationLockedFlow
                ? buildOrderMoreUrl("/menu", replacementParams)
                : "/menu"
            }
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
  // INVALID EXISTING ORDER
  // ==========================================================

  if (!isExistingOrderValid) {
    return (
      <main className="checkout-page checkout-page-v2">
        <section className="checkout-empty-state">
          <div className="checkout-empty-icon">
            <ShoppingBag size={36} />
          </div>

          <h1>Unable to add items</h1>

          <p>
            This order could not be found or is no longer
            accepting additional items.
          </p>

          <Link
            to="/orders"
            className="checkout-primary-link"
          >
            View My Orders
            <ArrowRight size={17} />
          </Link>
        </section>
      </main>
    );
  }

  // ==========================================================
  // SUBMIT ORDER
  // ==========================================================


async function handleSubmit(
  event: FormEvent<HTMLFormElement>
) {
  event.preventDefault();

  if (isSubmitting) {
    return;
  }

  setSubmitError("");

  if (!storeAvailability.isOpen) {
    setSubmitError(storeAvailability.message);
    return;
  }

  // ========================================================
  // PAYMENT METHOD VALIDATION
  // ========================================================

  if (selectablePaymentMethods.length === 0) {
    setSubmitError(
      isAddToOrderMode
        ? "UPI and counter payments are currently unavailable for additional items. Please contact cafe staff."
        : "Online and counter payments are currently unavailable. Please contact the cafe staff.",
    );
    return;
  }

  // ========================================================
  // ADD ITEMS TO EXISTING ORDER
  // ========================================================

  // This does not create another order or queue entry.
  // Ensure guest authentication is active so Firestore permits updating the customer's order.

  if (isAddToOrderMode && existingOrder) {
    setIsSubmitting(true);

    try {
      await continueAsGuest();

      const batch = await addItemsToOrder(existingOrder.id, {
        items: items.map((item) => ({
          cartItemId: item.cartItemId,
          menuItemId: item.menuItemId,
          name: item.name,
          basePrice: item.basePrice,
          customizations: item.customizations.map(
            (customization) => ({
              id: customization.id,
              name: customization.name,
              price: customization.price,
            }),
          ),
          unitPrice: item.unitPrice,
          quantity: item.quantity,
          specialInstructions: item.specialInstructions,
          image: item.image,
        })),
        paymentMethod: effectivePaymentMethod,
        ...(existingOrder.type === "dine-in"
          ? { serviceType: batchServiceType }
          : existingOrder.type === "takeaway"
            ? { serviceType: "takeaway" as const }
            : {}),
        ...(effectivePaymentMethod === "upi" &&
        upiTransactionReference.trim().length >= 4
          ? { paymentReference: upiTransactionReference.trim() }
          : {}),
        ...(isReplacementMode || cancelledCreditApplied > 0
          ? {
              replacement: {
                ...(replacementParams.replaceName
                  ? { itemName: replacementParams.replaceName }
                  : {}),
                ...(replacementParams.replaceIndex !== null &&
                replacementParams.replaceIndex !== undefined
                  ? { itemIndex: replacementParams.replaceIndex }
                  : {}),
                ...(replacementParams.replaceTarget
                  ? { targetType: replacementParams.replaceTarget }
                  : {}),
                ...(replacementParams.replaceBatchId
                  ? { batchId: replacementParams.replaceBatchId }
                  : {}),
                useCancelledCredit:
                  useCancelledCredit && availableCancelledCredit > 0,
              },
            }
          : {}),
      });

      if (!batch) {
        setSubmitError(
          "Unable to add these items. Please check the order and try again.",
        );
        setIsSubmitting(false);
        return;
      }

      if (
        effectivePaymentMethod === "upi" &&
        upiTransactionReference.trim().length >= 4 &&
        existingPendingBalance > 0
      ) {
        try {
          await submitPaymentReference({
            orderId: existingOrder.id,
            reference: upiTransactionReference.trim(),
            targetType: "combined",
          });
        } catch {
          // Batch reference already stored on the new batch
        }
      }

      clearCart();
      navigate(`/orders/${existingOrder.id}`);
      return;
    } catch (error) {
      console.error(
        "Smart Cafe: Unable to add items to existing order:",
        error,
      );

      setSubmitError(
        error instanceof Error
          ? error.message
          : "Unable to add items to your existing order.",
      );

      setIsSubmitting(false);
      return;
    }
  }

  // ========================================================
  // WAITING LOUNGE PARTY SIZE VALIDATION
  // ========================================================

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
    setPartySizeInput(String(parsedPartySize));
  }

  setIsSubmitting(true);

  // ========================================================
  // RETRY EXISTING WAITING LOUNGE ORDER
  // ========================================================

  // Reuse the existing order.
  // Never create another order during a queue retry.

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
        order: pendingQueueOrder,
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
  // TAKEAWAY & ROOM SERVICE VALIDATION
  // ========================================================

  if (
    (orderType === "takeaway" || orderType === "room-service") &&
    name.trim().length < 2
  ) {
    setSubmitError(
      orderType === "room-service"
        ? "Please enter your guest name for room service."
        : "Please enter your name for takeaway.",
    );
    setIsSubmitting(false);
    return;
  }

  if (
    orderType === "room-service" &&
    phone.trim().replace(/\D/g, "").length < 7
  ) {
    setSubmitError(
      "Please enter a valid mobile number. Restaurant staff will call to verify your Partner Lodge room order.",
    );
    setIsSubmitting(false);
    return;
  }

  if (orderType === "room-service" && roomQrSession) {
    if (roomQrSession.disabledReason) {
      setSubmitError(roomQrSession.disabledReason);
      setIsSubmitting(false);
      return;
    }

    try {
      const liveRoom = await getLodgeRoomById(roomQrSession.roomId);
      if (!liveRoom || liveRoom.isEnabled === false) {
        setSubmitError(
          liveRoom?.isEnabled === false
            ? `${liveRoom.roomServiceName} is currently disabled. Please contact Lodge Reception.`
            : "This Partner Lodge Room QR is no longer active. Please contact Lodge Reception.",
        );
        setIsSubmitting(false);
        return;
      }
      if (
        roomQrSession.token &&
        liveRoom.qrToken &&
        roomQrSession.token !== liveRoom.qrToken
      ) {
        setSubmitError(
          "This Room QR code has been rotated or replaced. Please scan the latest QR in your room.",
        );
        setIsSubmitting(false);
        return;
      }
      if (liveRoom.activeOrderId) {
        setSubmitError(
          `${liveRoom.roomServiceName || roomQrSession.roomServiceName} currently has active order #${liveRoom.activeOrderId}. Use My Orders → Order More to add items, or wait until the current order is completed for the next guest.`,
        );
        setIsSubmitting(false);
        return;
      }
    } catch {
      // Allow checkout to continue if Firestore room check is temporarily offline
    }
  }

  // ========================================================
  // DINE-IN VALIDATION
  // ========================================================

  if (orderType === "dine-in") {
    if (isResolvingQrTable) {
      setSubmitError(
        "Verifying your scanned QR table. Please wait a moment and try again.",
      );
      setIsSubmitting(false);
      return;
    }

    if (!selectedTableId) {
      if (isQrTableFlow && qrMatchedTable && qrTableIssue) {
        setSubmitError(
          `Table ${qrMatchedTable.number} is currently ${qrTableIssue}. Please contact cafe staff for assistance.`,
        );
      } else if (isReservationLockedFlow) {
        setSubmitError(
          requestedReservationObj?.orderId
            ? `Reservation ${requestedReservationId} is already linked to order ${requestedReservationObj.orderId}. Open My Orders to add more items.`
            : `We could not assign the reserved table for reservation ${requestedReservationId}. Please check My Reservations or ask cafe staff for assistance.`,
        );
      } else {
        setSubmitError(
          isQrTableFlow
            ? "We could not verify your scanned QR table. Please scan the table QR again or contact cafe staff."
            : "Please select an available table.",
        );
      }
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

    const isClaimedReservedTable =
      claimedReservation?.tableId === liveSelectedTable.id &&
      liveSelectedTable.status === "reserved";

    const isLockedToQrTable = Boolean(
      effectiveQrTable && effectiveQrTable.id === liveSelectedTable.id,
    );

    if (
      liveSelectedTable.isEnabled === false ||
      (liveSelectedTable.status !== "available" && !isClaimedReservedTable) ||
      liveSelectedTable.orderId
    ) {
      setSubmitError(
        `Table ${liveSelectedTable.number} is no longer available. Please select another table.`,
      );
      setIsSubmitting(false);
      return;
    }

    if (
      !isClaimedReservedTable &&
      !isLockedToQrTable &&
      !isReservationLockedFlow &&
      liveSelectedTable.capacity < partySize
    ) {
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
    orderType === "takeaway" || orderType === "room-service"
      ? name.trim()
      : orderType === "dine-in"
        ? claimedReservation?.customerName?.trim() || "Dine-In Guest"
        : "Waiting Lounge Guest";

  // ========================================================
  // CREATE NEW ORDER
  // ========================================================

  let order: Order | null;

  try {
    // Create or reuse the Firebase anonymous guest session.
    // This runs only for a brand-new order.
    const ownerUid = await continueAsGuest();

    order = await createOrder({
      customerId: profile?.id,

      // Firebase UID is separate from the cafe customer ID.
      ownerUid,

      customer: {
        name: customerName,

        phone:
          orderType === "takeaway" || orderType === "room-service"
            ? phone.trim() || undefined
            : orderType === "dine-in"
              ? claimedReservation?.customerPhone?.trim() || undefined
              : undefined,

        email:
          orderType === "takeaway" || orderType === "room-service"
            ? email.trim() || undefined
            : undefined,
      },

      items,
      type: orderType,
      paymentMethod: effectivePaymentMethod,
      ...(effectivePaymentMethod === "upi" &&
      upiTransactionReference.trim().length >= 4
        ? { paymentReference: upiTransactionReference.trim() }
        : {}),

      orderNotes:
        orderNotes.trim() || undefined,

      tableId:
        orderType === "dine-in"
          ? selectedTableId
          : undefined,

      roomId:
        orderType === "room-service" && roomQrSession
          ? roomQrSession.roomId
          : undefined,

      roomServiceName:
        orderType === "room-service" && roomQrSession
          ? roomQrSession.roomServiceName
          : undefined,

      reservationId:
        orderType === "dine-in" && claimedReservation
          ? claimedReservation.id
          : undefined,
    });
  } catch (error) {
    console.error(
      "Smart Cafe: Order creation failed:",
      error,
    );

    setSubmitError(
      error instanceof Error
        ? error.message
        : "Unable to place your order. Please try again.",
    );

    setIsSubmitting(false);
    return;
  }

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
        order: order,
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

  if (isTakeawayQrFlow || orderType === "takeaway") {
    clearTakeawayQr();
  }

  if (isRoomQrFlow || orderType === "room-service") {
    clearRoomQrSession();
  }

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
          to={
            isAddToOrderMode && addToOrderId
              ? `/orders/${addToOrderId}`
              : "/cart"
          }
          className="checkout-back-link"
        >
          <ArrowLeft size={16} />
          {isAddToOrderMode
            ? "Back to Order"
            : "Back to Cart"}
        </Link>

        <div className="checkout-title-row">
          <div>
            <span className="checkout-eyebrow">
              {settings.restaurantName.toUpperCase()} / FINAL STEP
            </span>

            <h1>
              {isAddToOrderMode
                ? "Add Items to Your Order"
                : "Complete Your Order"}
            </h1>

            <p>
              {isAddToOrderMode
                ? `Additional items for order ${existingOrder?.id}.`
                : "Choose how you would like to enjoy your food."}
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

      {!storeAvailability.isOpen && (
        <div style={{ maxWidth: "1200px", margin: "0 auto 20px" }}>
          <StoreClosedBanner
            restaurantName={settings.restaurantName}
            status={storeAvailability}
            roomServiceName={roomQrSession?.roomServiceName}
          />
        </div>
      )}

      {/* EXISTING ORDER INFORMATION */}

      {isAddToOrderMode && existingOrder && (
        <div className="checkout-error" role="status">
          <div>
            <strong>
              {isReplacementMode
                ? `Replacement for "${replacementParams.replaceName || "unavailable item"}" on order ${existingOrder.id}`
                : `Adding items to order ${existingOrder.id}`}
            </strong>

            <p>
              {existingOrder.type === "dine-in"
                ? `Original table: ${
                    existingOrderTable?.number ??
                    existingOrder.tableId ??
                    "Not assigned"
                  }. `
                : existingOrder.type === "room-service"
                  ? `Original room service: ${
                      existingOrder.roomServiceName || "Partner Lodge Room"
                    }. `
                  : existingOrder.type === "takeaway"
                    ? "Original order: Takeaway. "
                    : "Original order: Waiting Lounge. "}
              These customer-approved items stay attached to your existing order
              and will go straight to Kitchen / Staff after confirmation.
            </p>

            {availableCancelledCredit > 0 && (
              <label
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: "8px",
                  marginTop: "10px",
                  fontSize: "13px",
                  fontWeight: 600,
                  cursor: "pointer",
                }}
              >
                <input
                  type="checkbox"
                  checked={useCancelledCredit}
                  onChange={(event) =>
                    setUseCancelledCredit(event.target.checked)
                  }
                />
                <span>
                  Apply available cancelled-item credit (
                  {formatCurrency(availableCancelledCredit)}) to this{" "}
                  {isReplacementMode ? "replacement" : "addition"}
                </span>
              </label>
            )}
          </div>
        </div>
      )}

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
                : isAddToOrderMode
                  ? "Unable to add items"
                  : "Unable to place order"}
            </strong>

            <p>{submitError}</p>
          </div>

          {!isAddToOrderMode &&
            !isQrTableFlow &&
            !isReservationLockedFlow &&
            !pendingQueueOrder &&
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

          {/* ADD-MORE DINE-IN SERVICE CHOICE (SERVE AT TABLE VS TAKEAWAY PARCEL) */}

          {isAddToOrderMode && existingOrder?.type === "dine-in" && (
            <section className="checkout-card">
              <div className="checkout-card-heading">
                <span className="checkout-step-number">01</span>

                <div>
                  <h2>How should we serve these extra items?</h2>
                  <p>
                    Enjoy them right at Table{" "}
                    {existingOrderTable?.number ?? existingOrder.tableId} or have
                    us pack them as a Takeaway Parcel when you finish dining.
                  </p>
                </div>
              </div>

              <div className="checkout-order-types">
                <label
                  className={
                    "checkout-choice-card " +
                    (batchServiceType === "dine-in" ? "selected" : "")
                  }
                >
                  <input
                    type="radio"
                    name="batchServiceType"
                    value="dine-in"
                    checked={batchServiceType === "dine-in"}
                    onChange={() => setBatchServiceType("dine-in")}
                  />

                  <span className="checkout-choice-icon">
                    <Utensils size={23} />
                  </span>

                  <span className="checkout-choice-copy">
                    <strong>Serve at My Table</strong>
                    <small>
                      Bring freshly to Table{" "}
                      {existingOrderTable?.number ?? existingOrder.tableId}
                    </small>
                  </span>

                  <span className="checkout-choice-check">
                    <CheckCircle2 size={18} />
                  </span>
                </label>

                <label
                  className={
                    "checkout-choice-card " +
                    (batchServiceType === "takeaway" ? "selected" : "")
                  }
                >
                  <input
                    type="radio"
                    name="batchServiceType"
                    value="takeaway"
                    checked={batchServiceType === "takeaway"}
                    onChange={() => setBatchServiceType("takeaway")}
                  />

                  <span className="checkout-choice-icon">
                    <ShoppingBag size={23} />
                  </span>

                  <span className="checkout-choice-copy">
                    <strong>Takeaway Parcel (After Dining)</strong>
                    <small>
                      Pack neatly to carry home when you leave
                    </small>
                  </span>

                  <span className="checkout-choice-check">
                    <CheckCircle2 size={18} />
                  </span>
                </label>
              </div>
            </section>
          )}

          {/* ORDER TYPE */}

          {!isAddToOrderMode && (
            <section className="checkout-card">
              <div className="checkout-card-heading">
                <span className="checkout-step-number">
                  01
                </span>

                <div>
                  <h2>
                    {isQrTableFlow
                      ? "QR Table Dine-In Order"
                      : isReservationLockedFlow
                        ? "Reservation Dine-In Order"
                        : isRoomQrFlow
                          ? "Partner Lodge Room Service Order"
                          : isTakeawayQrFlow
                            ? "QR Takeaway Order"
                            : "How would you like your order?"}
                  </h2>

                  <p>
                    {isQrTableFlow
                      ? `Scanned QR code locked your session to Table ${
                          effectiveQrTable?.number ?? "selected"
                        } for Dine-In service.`
                      : isReservationLockedFlow
                        ? `Reservation ${requestedReservationId} locked your session to ${
                            reservedTableForClaim
                              ? `Table ${reservedTableForClaim.number}`
                              : "your reserved table"
                          } for Dine-In service.`
                        : isRoomQrFlow
                          ? `Scanned Room QR locked your session to ${roomQrSession?.roomServiceName}. Staff will call your phone number to verify this order before preparing.`
                          : isTakeawayQrFlow
                            ? "Scanned Takeaway QR code locked your session for fast counter pickup."
                            : "Select your preferred dining experience."}
                  </p>
                </div>
              </div>

              <div className="checkout-order-types">
                {isRoomQrFlow ? (
                  <label className="checkout-choice-card selected">
                    <input
                      type="radio"
                      name="orderType"
                      value="room-service"
                      checked
                      readOnly
                    />

                    <span className="checkout-choice-icon">
                      <BedDouble size={23} />
                    </span>

                    <span className="checkout-choice-copy">
                      <strong>Room Service · {roomQrSession?.roomServiceName}</strong>
                      <small>Staff call verification before kitchen prep</small>
                    </span>

                    <span className="checkout-choice-check">
                      <CheckCircle2 size={18} />
                    </span>
                  </label>
                ) : isTakeawayQrFlow ? (
                  <label className="checkout-choice-card selected">
                    <input
                      type="radio"
                      name="orderType"
                      value="takeaway"
                      checked
                      readOnly
                    />

                    <span className="checkout-choice-icon">
                      <ShoppingBag size={23} />
                    </span>

                    <span className="checkout-choice-copy">
                      <strong>Takeaway</strong>
                      <small>Ordered directly from Takeaway QR</small>
                    </span>

                    <span className="checkout-choice-check">
                      <CheckCircle2 size={18} />
                    </span>
                  </label>
                ) : (
                  <>
                {settings.dineInEnabled && (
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
                        {isQrTableFlow && effectiveQrTable
                          ? `Ordered directly from Table ${effectiveQrTable.number} QR`
                          : isReservationLockedFlow
                            ? `Ordered directly with Reservation ${requestedReservationId}`
                            : "Enjoy your meal at the cafe"}
                      </small>
                    </span>

                    <span className="checkout-choice-check">
                      <CheckCircle2 size={18} />
                    </span>
                  </label>
                )}

                {!isQrTableFlow && !isReservationLockedFlow && (
                  <>
                    {settings.waitingLoungeEnabled && (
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
                            Join the table queue &amp; play games while you wait
                          </small>
                        </span>

                        <span className="checkout-choice-check">
                          <CheckCircle2 size={18} />
                        </span>
                      </label>
                    )}

                    {settings.takeawayEnabled && (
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
                    )}
                  </>
                )}

                {!settings.dineInEnabled &&
                  !settings.waitingLoungeEnabled &&
                  !settings.takeawayEnabled && (
                    <p style={{ color: "#991b1b", fontWeight: 700, margin: 0 }}>
                      All customer ordering modes are currently paused by the cafe.
                    </p>
                  )}
                  </>
                )}

              </div>
            </section>
          )}

          {/* CLAIM RESERVATION ADVANCE CREDIT */}

          {!isAddToOrderMode &&
            !isTakeawayQrFlow &&
            !isRoomQrFlow &&
            !isReservationLockedFlow &&
            eligibleReservations.length > 0 && (
            <section className="checkout-card">
              <div className="checkout-card-heading">
                <span className="checkout-step-number">★</span>

                <div>
                  <h2>Claim Reservation Advance</h2>

                  <p>
                    {orderType === "dine-in"
                      ? "Apply your paid reservation advance directly to deduct it from your food bill."
                      : "Switch your order type to Dine In above to apply your paid reservation advance."}
                  </p>
                </div>
              </div>

              {orderType === "dine-in" && (
                <div className="checkout-payment-options">
                  {eligibleReservations.map((reservation) => {
                    const resTable = tables.find(
                      (item) => item.id === reservation.tableId,
                    );
                    const isSelected =
                      claimedReservation?.id === reservation.id;

                    return (
                      <label
                        key={reservation.id}
                        className={`checkout-payment-card ${
                          isSelected ? "selected" : ""
                        }`}
                      >
                        <input
                          type="radio"
                          name="claimReservation"
                          checked={isSelected}
                          onChange={() => {
                            setClaimSelection(reservation.id);
                            setSubmitError("");
                          }}
                        />

                        <span className="checkout-payment-icon">
                          <CheckCircle2 size={20} />
                        </span>

                        <span className="checkout-payment-copy">
                          <strong>
                            {(reservation.payment?.amountPaid ?? 0) > 0
                              ? `Claim ₹${reservation.payment.amountPaid} Advance`
                              : "Link Table Reservation"}{" "}
                            (
                            {resTable
                              ? `Table ${resTable.number}`
                              : reservation.tableId}
                            )
                          </strong>
                          <small>
                            {reservation.id} • {reservation.slot.date}{" "}
                            {reservation.slot.startTime}
                            {reservation.status === "checked-in"
                              ? " • Arrived (Checked In)"
                              : ""}
                          </small>
                        </span>

                        <span className="checkout-payment-radio" />
                      </label>
                    );
                  })}

                  <label
                    className={`checkout-payment-card ${
                      claimSelection === "none" ? "selected" : ""
                    }`}
                  >
                    <input
                      type="radio"
                      name="claimReservation"
                      checked={claimSelection === "none"}
                      onChange={() => {
                        setClaimSelection("none");
                        setSubmitError("");
                      }}
                    />

                    <span className="checkout-payment-icon">
                      <Wallet size={20} />
                    </span>

                    <span className="checkout-payment-copy">
                      <strong>Do not claim reservation advance now</strong>
                      <small>Keep your reservation unlinked for later.</small>
                    </span>

                    <span className="checkout-payment-radio" />
                  </label>
                </div>
              )}
            </section>
          )}

          {/* DINE-IN TABLE SELECTION */}

{!isAddToOrderMode &&
  orderType === "dine-in" && (
    <section className="checkout-card">
      <div className="checkout-card-heading">
        <span className="checkout-step-number">
          02
        </span>

        <div>
          <h2>
            {isQrTableFlow || isReservationLockedFlow
              ? "Your assigned table"
              : "Choose your table"}
          </h2>

          <p>
            {isQrTableFlow
              ? "Your table was identified automatically from its QR code."
              : isReservationLockedFlow
                ? "Your table was allotted automatically from your reservation."
                : "Select an available table for your group."}
          </p>
        </div>
      </div>

      {isQrTableFlow ? (
          isResolvingQrTable ? (
          <div className="checkout-no-tables">
            <div className="checkout-notice-icon">
              <Clock3 size={22} />
            </div>

            <div>
              <strong>
                Verifying QR table...
              </strong>

              <p>
                Loading your table details from the scanned QR code.
              </p>
            </div>
          </div>
        ) : effectiveQrTable ? (
          <div className="checkout-qr-assigned-card">
            <div className="checkout-qr-assigned-icon">
              <MapPin size={22} />
            </div>

            <div className="checkout-qr-assigned-body">
              <span className="checkout-qr-eyebrow">
                QR TABLE ALLOTTED
              </span>
              <strong>Table {effectiveQrTable.number}</strong>
              <small>
                Seats {effectiveQrTable.capacity} guests &bull; Assigned automatically via table QR
              </small>
            </div>

            <div className="checkout-qr-assigned-badge">
              <CheckCircle2 size={16} />
              <span>Confirmed</span>
            </div>
          </div>
        ) : (
          <div className="checkout-no-tables">
            <div className="checkout-notice-icon">
              <Clock3 size={22} />
            </div>

            <div>
              <strong>
                {qrMatchedTable
                  ? `Table ${qrMatchedTable.number} is currently ${qrTableIssue ?? "unavailable"}`
                  : "QR table unavailable"}
              </strong>

              <p>
                {qrMatchedTable
                  ? qrTableIssue === "occupied"
                    ? `Table ${qrMatchedTable.number} currently has an active order. If you already placed an order here, use "Order More" from My Orders, or ask cafe staff for assistance.`
                    : qrTableIssue === "cleaning"
                      ? `Table ${qrMatchedTable.number} is currently being cleaned and will be available shortly.`
                      : qrTableIssue === "reserved"
                        ? `Table ${qrMatchedTable.number} is reserved. Please contact cafe staff if this is your reservation.`
                        : `Table ${qrMatchedTable.number} is currently disabled. Please contact cafe staff for assistance.`
                  : "We could not verify the table from this QR code. Please contact cafe staff for assistance."}
              </p>
            </div>
          </div>
        )
      ) : isReservationLockedFlow ? (
        reservedTableForClaim && claimedReservation ? (
          <div className="checkout-qr-assigned-card">
            <div className="checkout-qr-assigned-icon">
              <MapPin size={22} />
            </div>

            <div className="checkout-qr-assigned-body">
              <span className="checkout-qr-eyebrow">
                RESERVATION TABLE ALLOTTED
              </span>
              <strong>Table {reservedTableForClaim.number}</strong>
              <small>
                Seats {reservedTableForClaim.capacity} guests &bull; Reservation{" "}
                {claimedReservation.id}
                {(claimedReservation.payment?.amountPaid ?? 0) > 0
                  ? ` • ₹${claimedReservation.payment.amountPaid} advance applied`
                  : ""}
              </small>
            </div>

            <div className="checkout-qr-assigned-badge">
              <CheckCircle2 size={16} />
              <span>Confirmed</span>
            </div>
          </div>
        ) : (
          <div className="checkout-no-tables">
            <div className="checkout-notice-icon">
              <Clock3 size={22} />
            </div>

            <div>
              <strong>
                {requestedReservationObj?.orderId
                  ? `Reservation ${requestedReservationId} already has an order`
                  : "Reserved table unavailable"}
              </strong>

              <p>
                {requestedReservationObj?.orderId
                  ? `Order ${requestedReservationObj.orderId} is already linked to this reservation. Open your order to add more items.`
                  : `We could not verify an active available/reserved table for reservation ${requestedReservationId}. Please check My Reservations or contact cafe staff for assistance.`}
              </p>

              {requestedReservationObj?.orderId && (
                <Link
                  to={`/orders/${encodeURIComponent(
                    requestedReservationObj.orderId,
                  )}`}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "6px",
                    marginTop: "10px",
                    fontWeight: 700,
                  }}
                >
                  Open Order #{requestedReservationObj.orderId}
                  <ArrowRight size={16} />
                </Link>
              )}
            </div>
          </div>
        )
      ) : suitableTables.length === 0 ? (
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
              </span>

              <span className="checkout-table-radio" />
            </label>
          ))}
        </div>
      )}
    </section>
  )}

          {/* TAKEAWAY & ROOM SERVICE CUSTOMER DETAILS */}

          {!isAddToOrderMode &&
            (orderType === "takeaway" || orderType === "room-service") && (
              <section className="checkout-card">
                <div className="checkout-card-heading">
                  <span className="checkout-step-number">
                    02
                  </span>

                  <div>
                    <h2>
                      {orderType === "room-service"
                        ? "Partner Lodge & Room Details"
                        : "Customer details"}
                    </h2>

                    <p>
                      {orderType === "room-service"
                        ? "Your Lodge and Room No. were identified automatically from the Room QR code."
                        : "Tell us who will collect this order."}
                    </p>
                  </div>
                </div>

                {orderType === "room-service" && roomQrSession && (
                  <div
                    className="checkout-qr-assigned-card"
                    style={{ marginBottom: "18px" }}
                  >
                    <div className="checkout-qr-assigned-icon">
                      <BedDouble size={22} />
                    </div>

                    <div className="checkout-qr-assigned-body">
                      <span className="checkout-qr-eyebrow">
                        PARTNER LODGE ROOM LOCKED
                      </span>
                      <strong>
                        {roomQrSession.lodgeName
                          ? `${roomQrSession.lodgeName} · Room ${roomQrSession.roomNumber || ""}`
                          : roomQrSession.roomServiceName}
                      </strong>
                      <small>
                        Delivering to {roomQrSession.roomServiceName} &bull; Staff will call your phone to verify before preparing
                      </small>
                    </div>

                    <div className="checkout-qr-assigned-badge">
                      <CheckCircle2 size={16} />
                      <span>Room QR</span>
                    </div>
                  </div>
                )}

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
                      Phone number{" "}
                      <span>
                        {orderType === "room-service" ? "Required for Call Verification" : "Optional"}
                      </span>
                    </label>

                    <input
                      id="customer-phone"
                      type="tel"
                      value={phone}
                      onChange={(event) => {
                        setPhone(event.target.value);
                        setSubmitError("");
                      }}
                      placeholder="Enter phone number"
                      required={orderType === "room-service"}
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

          {!isAddToOrderMode &&
            orderType === "waiting-lounge" && (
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
                {isAddToOrderMode ? "01" : "03"}
              </span>

              <div>
                <h2>Payment method</h2>

                <p>
                  Choose an available payment option (dine-in &amp; takeaway are paid at counter or via UPI when enabled).
                </p>
              </div>
            </div>

            {selectablePaymentMethods.length === 0 ? (
              <div
                className="checkout-error"
                role="status"
              >
                <strong>No payment methods available</strong>

                <p>
                  {isAddToOrderMode
                    ? "UPI and counter payments are currently disabled. Please contact cafe staff or ask an administrator to enable one of these methods."
                    : "All payment methods are currently disabled. Please contact cafe staff or ask an administrator to enable a payment method."}
                </p>
              </div>
            ) : (
              <div className="checkout-payment-options">

                {selectablePaymentMethods.includes("upi") && (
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

                {/* Card is available only for normal checkout.
                    Additional batches do not yet support card
                    payment verification in OrderContext. */}

                {!isAddToOrderMode &&
                  selectablePaymentMethods.includes("card") && (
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

                {selectablePaymentMethods.includes("counter") && (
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

            {!isAddToOrderMode &&
              effectivePaymentMethod === "card" &&
              selectablePaymentMethods.includes("card") && (
                <p className="checkout-party-help">
                  Card payments are not yet connected to a live
                  payment gateway. No card payment is collected.
                </p>
              )}

            {/* UPI PAYMENT QR */}

            {effectivePaymentMethod === "upi" &&
              selectablePaymentMethods.includes("upi") && (
                <div className="checkout-upi-panel">
                  <h3>{settings.paymentDisplayName}</h3>

                  <p>
                    {settings.paymentInstructions}
                  </p>

                  <div className="checkout-upi-amount">
                    <span>
                      {isAddToOrderMode && existingPendingBalance > 0
                        ? "Combined Amount to Pay (Existing Due + New Items)"
                        : "Amount to pay"}
                    </span>

                    <strong>
                      {formatCurrency(combinedPayableAmount)}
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

                  {upiPaymentUri && (
                    <a
                      className="checkout-upi-open"
                      href={upiPaymentUri}
                    >
                      Pay Now / Open UPI App
                    </a>
                  )}

                  <div
                    style={{
                      marginTop: "14px",
                      textAlign: "left",
                      display: "grid",
                      gap: "6px",
                    }}
                  >
                    <label
                      htmlFor="checkout-upi-reference"
                      style={{
                        fontSize: "12px",
                        fontWeight: 700,
                        color: "#374151",
                      }}
                    >
                      UPI Transaction Reference / UTR (Optional — or enter
                      after placing order)
                    </label>
                    <input
                      id="checkout-upi-reference"
                      type="text"
                      value={upiTransactionReference}
                      onChange={(event) =>
                        setUpiTransactionReference(event.target.value)
                      }
                      placeholder="Enter 12-digit UTR / UPI reference if already paid"
                      maxLength={80}
                      style={{
                        padding: "9px 11px",
                        borderRadius: "8px",
                        border: "1px solid #d1d5db",
                        font: "inherit",
                        fontSize: "13px",
                        background: "#ffffff",
                      }}
                    />
                  </div>

                  <p className="checkout-upi-warning">
                    After paying, show your payment receipt or submit the UTR
                    reference. Submitting a reference alone never marks your
                    order paid — staff will verify receipt on the cafe UPI
                    account.
                  </p>
                </div>
              )}
          </section>

          {/* ORDER NOTES */}

          {!isAddToOrderMode && (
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
          )}

        </div>

        {/* ORDER SUMMARY */}

        <aside className="checkout-summary">

          <div className="checkout-summary-heading">
            <span>FINAL REVIEW</span>

            <h2>
              {isAddToOrderMode
                ? "Additional items"
                : "Your order"}
            </h2>

            <p>
              {items.length} different{" "}
              {items.length === 1 ? "item" : "items"} selected
            </p>
          </div>

          {isAddToOrderMode && existingOrder && (
            <div className="checkout-summary-detail">
              <span>Existing order</span>
              <strong>{existingOrder.id}</strong>
            </div>
          )}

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

            {/* SHOW THE ORIGINAL TABLE IN ORDER MORE MODE */}

            {isAddToOrderMode &&
              existingOrder?.type === "dine-in" && (
                <div className="checkout-summary-detail">
                  <span>Original table</span>

                  <strong>
                    Table{" "}
                    {existingOrderTable?.number ??
                      existingOrder.tableId ??
                      "Not assigned"}
                  </strong>
                </div>
              )}

            {!isAddToOrderMode &&
              orderType === "dine-in" &&
              selectedDineInTable && (
                <div className="checkout-summary-detail">
                  <span>Selected table</span>

                  <strong>
                    Table {selectedDineInTable.number}
                  </strong>
                </div>
              )}

            {!isAddToOrderMode &&
              orderType === "waiting-lounge" && (
                <div className="checkout-summary-detail">
                  <span>Waiting people</span>

                  <strong>{partySize}</strong>
                </div>
              )}

            {!isAddToOrderMode &&
              orderType === "room-service" &&
              roomQrSession && (
                <div className="checkout-summary-detail">
                  <span>Room Service</span>
                  <strong>{roomQrSession.roomServiceName}</strong>
                </div>
              )}

            <div className="checkout-summary-detail">
              <span>Order type</span>

              <strong>
                {isAddToOrderMode
                  ? existingOrder?.type === "dine-in"
                    ? "Dine In"
                    : existingOrder?.type === "room-service"
                      ? `Room Service${existingOrder.roomServiceName ? ` (${existingOrder.roomServiceName})` : ""}`
                      : existingOrder?.type === "takeaway"
                        ? "Takeaway"
                        : "Waiting Lounge"
                  : orderType === "dine-in"
                    ? "Dine In"
                    : orderType === "room-service"
                      ? "Room Service"
                      : orderType === "waiting-lounge"
                        ? "Waiting Lounge"
                        : "Takeaway"}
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

          {claimedReservationCredit > 0 && (
            <div className="checkout-price-row">
              <span>Reservation Advance Claimed</span>

              <strong style={{ color: "#15803d" }}>
                -{formatCurrency(claimedReservationCredit)}
              </strong>
            </div>
          )}

          {cancelledCreditApplied > 0 && (
            <div className="checkout-price-row">
              <span>Cancelled Item Credit Applied</span>

              <strong style={{ color: "#15803d" }}>
                -{formatCurrency(cancelledCreditApplied)}
              </strong>
            </div>
          )}

          <div className="checkout-grand-total">
            <span>
              {isAddToOrderMode ? "New Items Payable" : "Total payable"}
            </span>

            <strong>
              {formatCurrency(totalAmount)}
            </strong>
          </div>

          {isAddToOrderMode && existingOrder && (
            <>
              <div className="checkout-price-row" style={{ marginTop: "6px" }}>
                <span>Existing Order Total (#{existingOrder.id})</span>
                <strong>{formatCurrency(existingOrderCombinedTotal)}</strong>
              </div>
              <div className="checkout-grand-total" style={{ marginTop: "4px" }}>
                <span>Combined Bill Total</span>
                <strong>{formatCurrency(combinedGrandTotalPreview)}</strong>
              </div>
              {existingPendingBalance > 0 && (
                <div className="checkout-price-row" style={{ marginTop: "4px", color: "#92400e" }}>
                  <span>Combined Pending Balance Due</span>
                  <strong>{formatCurrency(combinedPayableAmount)}</strong>
                </div>
              )}
            </>
          )}

          <p className="checkout-tax-caption">
            {isAddToOrderMode
              ? "Tax is calculated separately for these additional items."
              : "Includes applicable tax calculated for this order."}
          </p>

          {/* SUBMIT BUTTON */}

          <button
            type="submit"
            className="checkout-submit-button"
            disabled={
              !storeAvailability.isOpen ||
              isSubmitting ||
              selectablePaymentMethods.length === 0 ||
              (
                !isAddToOrderMode &&
                orderType === "dine-in" &&
                suitableTables.length === 0
              )
            }
          >
            {isSubmitting ? (
              isAddToOrderMode
                ? "Adding Items..."
                : "Placing Order..."
            ) : pendingQueueOrder ? (
              <>
                Retry Queue Creation
                <ArrowRight size={18} />
              </>
            ) : isAddToOrderMode ? (
              <>
                Add Items to Existing Order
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
              {isAddToOrderMode
                ? "Your additional items will be recorded separately from the original order."
                : "Review your details before placing your order."}
            </span>
          </div>

          <Link
            to={
              isAddToOrderMode && addToOrderId
                ? `/orders/${addToOrderId}`
                : "/cart"
            }
            className="checkout-edit-cart"
          >
            <ArrowLeft size={14} />
            {isAddToOrderMode
              ? "Return to existing order"
              : "Return to cart"}
          </Link>

        </aside>

      </form>
    </main>
  );
}
