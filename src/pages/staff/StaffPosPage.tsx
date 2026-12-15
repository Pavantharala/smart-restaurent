import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  BarChart3,
  Barcode,
  Camera,
  CheckCircle2,
  ChefHat,
  Download,
  ExternalLink,
  FileText,
  Grid,
  Lock,
  MessageCircle,
  Minus,
  Package,
  PauseCircle,
  Pencil,
  Plus,
  Printer,
  ReceiptText,
  RotateCcw,
  Search,
  Share2,
  ShieldCheck,
  ShoppingCart,
  Trash2,
  UserPlus,
  Utensils,
  X,
} from "lucide-react";
import { QRCodeSVG } from "qrcode.react";

import { useMenu } from "../../context/MenuContext";
import { useInventory } from "../../context/InventoryContext";
import { useSettings } from "../../context/SettingsContext";
import { usePos } from "../../context/PosContext";
import { useTable } from "../../context/TableContext";
import { useOrder } from "../../context/OrderContext";
import { useAuth } from "../../context/AuthContext";
import { useQueue } from "../../context/QueueContext";
import { useReservation } from "../../context/ReservationContext";
import { formatCategoryName } from "../../data/categories";
import {
  computePosTotals,
  formatPosReceiptText,
} from "../../services/posFirestore";
import {
  saveCashReconciliationInFirestore,
  subscribeToRefunds,
} from "../../services/paymentFirestore";
import {
  DEFAULT_ADMIN_SECURITY_CONFIG,
  recordSecurityAuditLog,
  subscribeToAdminSecurityConfig,
} from "../../services/securityFirestore";
import { db } from "../../firebase";
import { formatCurrency } from "../../utils/formatCurrency";
import { findMenuItemByBarcodeOrCode } from "../../utils/barcode";
import { buildPosWhatsAppUrl } from "../../utils/whatsappOrderShare";
import OrderSlipModal from "../../components/orders/OrderSlipModal";
import StaffReasonModal, {
  type StaffReasonResult,
} from "../../components/security/StaffReasonModal";
import type { Order, OrderAdditionBatch } from "../../types/Order";
import type { MenuItem } from "../../types/Menu";
import type { AdminSecurityConfig } from "../../types/Security";
import type { RefundRecord } from "../../types/Financial";
import type {
  PosCartLine,
  PosDiscountType,
  PosPaymentMode,
  PosTransaction,
} from "../../types/Pos";

import "./StaffPosPage.css";

type TerminalTab = "terminal" | "bills" | "reports";
type ServiceMode =
  | "dine-in"
  | "pickup"
  | "room-service"
  | "waiting-lounge"
  | "quick-bill";
type TableFilter =
  | "all"
  | "occupied"
  | "dine-in"
  | "pickup"
  | "room-service"
  | "held"
  | "available"
  | "reserved"
  | "cleaning";
type BillsScope = "today" | "all";
type ReportSection = "summary" | "items" | "payments" | "tax";

const HELD_BILLS_STORAGE_KEY = "smart-cafe-staff-held-bills";

interface HeldBillRecord {
  id: string;
  label: string;
  serviceMode: ServiceMode;
  selectedTableId?: string;
  customerName: string;
  customerPhone: string;
  orderNotes: string;
  discountType: PosDiscountType;
  discountInput: string;
  partySize: number;
  items: PosCartLine[];
  totalAmount: number;
  heldAt: string;
}

function loadHeldBills(): HeldBillRecord[] {
  try {
    const raw = localStorage.getItem(HELD_BILLS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as HeldBillRecord[]) : [];
  } catch {
    return [];
  }
}

function persistHeldBills(bills: HeldBillRecord[]) {
  try {
    localStorage.setItem(HELD_BILLS_STORAGE_KEY, JSON.stringify(bills));
  } catch {
    // Ignore storage quota errors
  }
}

interface UnifiedBillRow {
  id: string;
  source: "pos" | "order";
  tableOrMode: string;
  orderType: string;
  status: string;
  customerName: string;
  amount: number;
  createdAt: string;
  paymentLabel: string;
  cashAmount: number;
  upiAmount: number;
  taxAmount: number;
  items: { name: string; quantity: number; unitPrice: number }[];
  posTx?: PosTransaction;
  order?: Order;
}

function getLocalDateKey(isoOrDate: string | Date): string {
  const date = typeof isoOrDate === "string" ? new Date(isoOrDate) : isoOrDate;
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString("en-CA");
}

function downloadFile(filename: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.setAttribute("download", filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export default function StaffPosPage() {
  const [searchParams] = useSearchParams();
  const requestedReservationId = searchParams.get("reservationId") || "";
  const requestedTableId =
    searchParams.get("table") || searchParams.get("tableId") || "";

  return (
    <StaffPosTerminalInner
      key={`${requestedTableId}:${requestedReservationId}`}
      requestedReservationId={requestedReservationId}
      requestedTableId={requestedTableId}
    />
  );
}

function StaffPosTerminalInner({
  requestedReservationId,
  requestedTableId,
}: {
  requestedReservationId: string;
  requestedTableId: string;
}) {
  const { user, role } = useAuth();
  const { menuItems, getItemById } = useMenu();
  const { getInventoryForItem } = useInventory();
  const { settings, updateSettings } = useSettings();
  const { posTransactions, createPosSale } = usePos();
  const { tables, getTableById } = useTable();
  const { addToQueue } = useQueue();
  const { getReservationById } = useReservation();
  const {
    orders,
    createOrder,
    addItemsToOrder,
    confirmPayment,
    confirmSplitPayment,
    completeOrderForTableRelease,
    modifyRunningOrderItem,
  } = useOrder();

  const linkedReservation = useMemo(() => {
    if (!requestedReservationId) return undefined;
    const candidate = getReservationById(requestedReservationId);
    if (
      candidate &&
      !candidate.orderId &&
      ["pending", "confirmed", "waiting", "checked-in"].includes(
        candidate.status,
      )
    ) {
      return candidate;
    }
    return undefined;
  }, [requestedReservationId, getReservationById]);

  const initialTableId = linkedReservation?.tableId || requestedTableId;

  // Top-level workspace state
  const [activeTab, setActiveTab] = useState<TerminalTab>("terminal");
  const [showTablesGrid, setShowTablesGrid] = useState<boolean>(
    () => !initialTableId,
  );
  const [tableFilter, setTableFilter] = useState<TableFilter>("all");

  // Service & selected table
  const [serviceMode, setServiceMode] = useState<ServiceMode>(
    initialTableId ? "dine-in" : "quick-bill",
  );
  const [selectedTableId, setSelectedTableId] = useState<string>(initialTableId);
  const [partySize, setPartySize] = useState<number>(2);

  // Catalog filter + search autocomplete
  const [selectedCategory, setSelectedCategory] = useState<string>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [searchFocused, setSearchFocused] = useState(false);

  // Current cart lines + customer/order details
  const [cartLines, setCartLines] = useState<PosCartLine[]>([]);
  const [editingLineId, setEditingLineId] = useState<string | null>(null);
  const [editPriceInput, setEditPriceInput] = useState("");
  const [editNoteInput, setEditNoteInput] = useState("");
  const [showCustomerInputs, setShowCustomerInputs] = useState<boolean>(() =>
    Boolean(linkedReservation),
  );
  const [customerName, setCustomerName] = useState<string>(
    () => linkedReservation?.customerName ?? "",
  );
  const [customerPhone, setCustomerPhone] = useState<string>(
    () => linkedReservation?.customerPhone ?? "",
  );
  const [salesChannel, setSalesChannel] = useState<string>("Direct Counter");
  const [externalOrderRef, setExternalOrderRef] = useState<string>("");
  const [orderNotes, setOrderNotes] = useState("");

  // Discount (for Quick Bill)
  const [discountType, setDiscountType] = useState<PosDiscountType>("none");
  const [discountInput, setDiscountInput] = useState("");

  // Running order item inline editor
  const [selectedPickupOrderId, setSelectedPickupOrderId] = useState<string>("");
  const [selectedRoomOrderId, setSelectedRoomOrderId] = useState<string>("");
  const [editingRunningKey, setEditingRunningKey] = useState<string | null>(null);
  const [runningEditQty, setRunningEditQty] = useState("1");
  const [runningEditPrice, setRunningEditPrice] = useState("0");
  const [runningEditNote, setRunningEditNote] = useState("");

  // Held / Parked Bills
  const [heldBills, setHeldBills] = useState<HeldBillRecord[]>(() =>
    loadHeldBills(),
  );

  // Barcode scanner modal
  const [scanModalOpen, setScanModalOpen] = useState(false);
  const [scanCodeInput, setScanCodeInput] = useState("");
  const [cameraScanStatus, setCameraScanStatus] = useState("");
  const scanVideoRef = useRef<HTMLVideoElement | null>(null);

  // Feedback
  const [statusNotice, setStatusNotice] = useState("");
  const [errorMessage, setErrorMessage] = useState("");
  const [isBusy, setIsBusy] = useState(false);

  // Payment Settlement Modal
  const [settleModalOpen, setSettleModalOpen] = useState(false);
  const [settleTargetOrder, setSettleTargetOrder] = useState<Order | null>(null);
  const [settleIncludesCartAddOns, setSettleIncludesCartAddOns] = useState(false);
  const [paymentMode, setPaymentMode] = useState<PosPaymentMode>("cash");
  const [cashTenderedInput, setCashTenderedInput] = useState("");
  const [splitCashInput, setSplitCashInput] = useState("");
  const [upiReferenceInput, setUpiReferenceInput] = useState("");
  const [upiConfirmed, setUpiConfirmed] = useState(false);
  const [selectedSettlementPlatform, setSelectedSettlementPlatform] =
    useState<string>("");
  const [settlementExtraDiscountInput, setSettlementExtraDiscountInput] =
    useState("");
  const [settlementParcelChargeInput, setSettlementParcelChargeInput] =
    useState("");
  const [adminSettlementOpen, setAdminSettlementOpen] = useState(false);
  const [newSettlementModeInput, setNewSettlementModeInput] = useState("");
  const [settlementCustomizeMsg, setSettlementCustomizeMsg] = useState("");

  // Receipt & KOT viewer modals
  const [activeReceipt, setActiveReceipt] = useState<PosTransaction | null>(
    null,
  );
  const [activeOrderSlip, setActiveOrderSlip] = useState<Order | null>(null);
  const [activeOrderSlipMode, setActiveOrderSlipMode] = useState<"bill" | "kot">("bill");
  const [activeKotBatchId, setActiveKotBatchId] = useState<string | undefined>(undefined);
  const [autoPrintOrderSlip, setAutoPrintOrderSlip] = useState(false);
  const [shareFeedback, setShareFeedback] = useState("");

  // Staff security & mandatory reason/accounting state (NO Admin PIN)
  const [securityConfig, setSecurityConfig] = useState<AdminSecurityConfig>(
    DEFAULT_ADMIN_SECURITY_CONFIG,
  );
  const [kotReviewModalOpen, setKotReviewModalOpen] = useState(false);
  const [pendingStaffReasonAction, setPendingStaffReasonAction] = useState<{
    title: string;
    actionSummary: string;
    defaultReason?: string;
    confirmLabel?: string;
    onApprove: (res: StaffReasonResult) => Promise<void> | void;
  } | null>(null);

  // Shift Cash Drawer Blind Closing state
  const [refunds, setRefunds] = useState<RefundRecord[]>([]);
  const [openingCashInput, setOpeningCashInput] = useState("0");
  const [countedCashInput, setCountedCashInput] = useState("");
  const [cashExpensesInput, setCashExpensesInput] = useState("0");
  const [cashWithdrawalInput, setCashWithdrawalInput] = useState("0");
  const [shiftCloseNotes, setShiftCloseNotes] = useState("");
  const [shiftCloseSaving, setShiftCloseSaving] = useState(false);
  const [shiftCloseSuccess, setShiftCloseSuccess] = useState("");

  useEffect(() => {
    const canSyncFirestore =
      Boolean(user?.uid) &&
      !user?.uid.startsWith("local-") &&
      (role === "staff" || role === "admin");
    if (!canSyncFirestore) {
      return undefined;
    }
    const unsubSec = subscribeToAdminSecurityConfig((cfg) => {
      setSecurityConfig(cfg);
    });
    const unsubRef = subscribeToRefunds(
      (list) => setRefunds(list),
      () => {},
      db,
    );
    return () => {
      unsubSec();
      unsubRef();
    };
  }, [role, user?.uid]);

  // Bills & Receipts tab
  const [billsScope, setBillsScope] = useState<BillsScope>("today");
  const [billsSearch, setBillsSearch] = useState("");
  const [selectedBillId, setSelectedBillId] = useState<string>("");

  // Today's Reports tab
  const [reportSection, setReportSection] = useState<ReportSection>("summary");
  const [reportDate, setReportDate] = useState<string>(() =>
    getLocalDateKey(new Date()),
  );

  const effectiveTableId = linkedReservation
    ? linkedReservation.tableId
    : selectedTableId;
  const effectiveServiceMode: ServiceMode = linkedReservation
    ? "dine-in"
    : serviceMode === "dine-in" && settings.dineInEnabled === false
      ? "quick-bill"
      : serviceMode === "pickup" && settings.takeawayEnabled === false
        ? "quick-bill"
        : serviceMode === "waiting-lounge" &&
            settings.waitingLoungeEnabled === false
          ? "quick-bill"
          : serviceMode;

  const enabledTables = useMemo(
    () =>
      tables
        .filter((t) => t.isEnabled !== false)
        .sort((a, b) => a.number - b.number),
    [tables],
  );

  const activeOrderByTableId = useMemo(() => {
    const map = new Map<string, Order>();
    for (const order of orders) {
      if (
        order.type === "dine-in" &&
        order.tableId &&
        order.status !== "completed" &&
        order.status !== "cancelled"
      ) {
        map.set(order.tableId, order);
      }
    }
    return map;
  }, [orders]);

  const selectedTable = effectiveTableId
    ? getTableById(effectiveTableId)
    : undefined;
  const activeTableOrder =
    effectiveServiceMode === "dine-in" && effectiveTableId
      ? activeOrderByTableId.get(effectiveTableId)
      : undefined;

  const activePickupOrders = useMemo(
    () =>
      orders
        .filter(
          (order) =>
            order.type === "takeaway" &&
            order.status !== "completed" &&
            order.status !== "cancelled",
        )
        .sort(
          (a, b) =>
            new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
        ),
    [orders],
  );

  const activePickupOrder =
    effectiveServiceMode === "pickup" && selectedPickupOrderId
      ? activePickupOrders.find((o) => o.id === selectedPickupOrderId)
      : undefined;

  const activeRoomOrders = useMemo(
    () =>
      orders
        .filter(
          (order) =>
            order.type === "room-service" &&
            order.status !== "completed" &&
            order.status !== "cancelled",
        )
        .sort(
          (a, b) =>
            new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
        ),
    [orders],
  );

  const activeRoomOrder =
    effectiveServiceMode === "room-service" && selectedRoomOrderId
      ? activeRoomOrders.find((o) => o.id === selectedRoomOrderId)
      : undefined;

  const activeRunningOrder =
    activeTableOrder ?? activePickupOrder ?? activeRoomOrder;

  const filteredTables = useMemo(() => {
    return enabledTables.filter((table) => {
      if (tableFilter === "all" || tableFilter === "dine-in") return true;
      if (
        tableFilter === "pickup" ||
        tableFilter === "room-service" ||
        tableFilter === "held"
      ) {
        return false;
      }
      if (tableFilter === "occupied") {
        return (
          table.status === "occupied" || activeOrderByTableId.has(table.id)
        );
      }
      return table.status === tableFilter;
    });
  }, [enabledTables, tableFilter, activeOrderByTableId]);

  const filteredPickupTiles = useMemo(() => {
    if (
      tableFilter === "available" ||
      tableFilter === "reserved" ||
      tableFilter === "cleaning" ||
      tableFilter === "dine-in" ||
      tableFilter === "room-service" ||
      tableFilter === "held"
    ) {
      return [];
    }
    return activePickupOrders;
  }, [activePickupOrders, tableFilter]);

  const filteredRoomTiles = useMemo(() => {
    if (
      tableFilter === "available" ||
      tableFilter === "reserved" ||
      tableFilter === "cleaning" ||
      tableFilter === "dine-in" ||
      tableFilter === "pickup" ||
      tableFilter === "held"
    ) {
      return [];
    }
    return activeRoomOrders;
  }, [activeRoomOrders, tableFilter]);

  const filteredHeldTiles = useMemo(() => {
    if (
      tableFilter === "available" ||
      tableFilter === "reserved" ||
      tableFilter === "cleaning" ||
      tableFilter === "dine-in" ||
      tableFilter === "pickup" ||
      tableFilter === "room-service"
    ) {
      return [];
    }
    return heldBills;
  }, [heldBills, tableFilter]);

  const categories = useMemo(() => {
    const seen = new Set<string>();
    for (const item of menuItems) {
      seen.add(item.category);
    }
    return Array.from(seen).sort();
  }, [menuItems]);

  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return menuItems.filter((item) => {
      if (selectedCategory !== "all" && item.category !== selectedCategory) {
        return false;
      }
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q) ||
        (item.subCategory ?? "").toLowerCase().includes(q) ||
        (item.barcode ?? "").toLowerCase().includes(q) ||
        (item.shortCode ?? "").toLowerCase().includes(q) ||
        item.id.toLowerCase().includes(q)
      );
    });
  }, [menuItems, selectedCategory, searchQuery]);

  const autocompleteMatches = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q || !searchFocused) return [];
    return menuItems
      .filter(
        (item) =>
          item.isAvailable &&
          (item.name.toLowerCase().includes(q) ||
            (item.barcode ?? "").toLowerCase().includes(q) ||
            (item.shortCode ?? "").toLowerCase().includes(q)),
      )
      .slice(0, 8);
  }, [menuItems, searchQuery, searchFocused]);

  const parsedDiscountValue = Math.max(0, Number(discountInput) || 0);
  const billTotals = useMemo(
    () =>
      computePosTotals({
        items: cartLines,
        discountType: effectiveServiceMode === "quick-bill" ? discountType : "none",
        discountValue:
          effectiveServiceMode === "quick-bill" ? parsedDiscountValue : 0,
        gstRate: settings.gstRate,
      }),
    [
      cartLines,
      effectiveServiceMode,
      discountType,
      parsedDiscountValue,
      settings.gstRate,
    ],
  );

  const reservationCreditAvailable = linkedReservation
    ? Math.max(0, Number(linkedReservation.payment?.amountPaid) || 0)
    : 0;
  const reservationCreditApplied = Math.min(
    billTotals.totalAmount,
    reservationCreditAvailable,
  );
  const payableDraftTotal = Math.max(
    0,
    Math.round((billTotals.totalAmount - reservationCreditApplied) * 100) / 100,
  );

  const getOrderCombinedTotal = (order: Order) => {
    const batchTotal = (order.additionalBatches ?? [])
      .filter((b) => b.status !== "cancelled")
      .reduce((sum, b) => sum + (Number(b.totalAmount) || 0), 0);
    return Math.round(((Number(order.totalAmount) || 0) + batchTotal) * 100) / 100;
  };

  const getOrderPendingDueTotal = (order: Order) => {
    const origDue =
      order.paymentStatus === "paid" ? 0 : Number(order.totalAmount) || 0;
    const batchDue = (order.additionalBatches ?? [])
      .filter((b) => b.status !== "cancelled" && b.paymentStatus !== "paid")
      .reduce((sum, b) => sum + (Number(b.totalAmount) || 0), 0);
    return Math.round((origDue + batchDue) * 100) / 100;
  };

  const settlementParcelCharge =
    !settleTargetOrder && settings.settlementFeatures?.enableParcelCharge
      ? Math.max(0, Number(settlementParcelChargeInput) || 0)
      : 0;

  const settlementExtraDiscount =
    !settleTargetOrder && settings.settlementFeatures?.enableExtraDiscount
      ? Math.max(0, Number(settlementExtraDiscountInput) || 0)
      : 0;

  const effectiveQuickSettlementLines = useMemo(() => {
    if (settlementParcelCharge <= 0) return cartLines;
    return [
      ...cartLines,
      {
        lineId: "parcel-packaging-charge",
        menuItemId: "parcel-packaging-charge",
        name: "Parcel / Packaging Charge",
        category: "snacks" as const,
        unitPrice: Math.round(settlementParcelCharge * 100) / 100,
        quantity: 1,
      },
    ];
  }, [cartLines, settlementParcelCharge]);

  const effectiveQuickSettlementTotals = useMemo(() => {
    const useCombinedFixed = settlementExtraDiscount > 0;
    const baseDisc = billTotals.discountAmount;
    return computePosTotals({
      items: effectiveQuickSettlementLines,
      discountType: useCombinedFixed
        ? "fixed"
        : effectiveServiceMode === "quick-bill"
          ? discountType
          : "none",
      discountValue: useCombinedFixed
        ? Math.round((baseDisc + settlementExtraDiscount) * 100) / 100
        : effectiveServiceMode === "quick-bill"
          ? parsedDiscountValue
          : 0,
      gstRate: settings.gstRate,
    });
  }, [
    effectiveQuickSettlementLines,
    settlementExtraDiscount,
    billTotals.discountAmount,
    effectiveServiceMode,
    discountType,
    parsedDiscountValue,
    settings.gstRate,
  ]);

  const effectiveQuickPayableTotal = Math.max(
    0,
    Math.round(
      (effectiveQuickSettlementTotals.totalAmount - reservationCreditApplied) *
        100,
    ) / 100,
  );

  const settlementTargetTotal = settleTargetOrder
    ? Math.round(
        (getOrderPendingDueTotal(settleTargetOrder) +
          (settleIncludesCartAddOns ? payableDraftTotal : 0)) *
          100,
      ) / 100
    : effectiveQuickPayableTotal;

  const paymentBreakdown = useMemo(() => {
    const grandTotal = settlementTargetTotal;
    if (paymentMode === "cash") {
      return { cashAmount: grandTotal, upiAmount: 0 };
    }
    if (paymentMode === "upi") {
      return { cashAmount: 0, upiAmount: grandTotal };
    }
    const rawSplit = Math.max(0, Number(splitCashInput) || 0);
    const cashAmount = Math.min(grandTotal, Math.round(rawSplit * 100) / 100);
    const upiAmount = Math.max(
      0,
      Math.round((grandTotal - cashAmount) * 100) / 100,
    );
    return { cashAmount, upiAmount };
  }, [settlementTargetTotal, paymentMode, splitCashInput]);

  const cashTenderedNum = Math.max(0, Number(cashTenderedInput) || 0);
  const returnChangeAmount =
    paymentMode === "cash" && cashTenderedNum > paymentBreakdown.cashAmount
      ? Math.round((cashTenderedNum - paymentBreakdown.cashAmount) * 100) / 100
      : 0;

  const upiUri = useMemo(() => {
    if (!settings.upiId || paymentBreakdown.upiAmount <= 0) return "";
    const params = new URLSearchParams({
      pa: settings.upiId,
      pn: settings.upiPayeeName || settings.restaurantName || "Aroma Bakery",
      am: paymentBreakdown.upiAmount.toFixed(2),
      cu: "INR",
      tn: settleTargetOrder
        ? `Order ${settleTargetOrder.id}`
        : `${settings.restaurantName} Counter`,
    });
    return `upi://pay?${params.toString()}`;
  }, [
    settings.upiId,
    settings.upiPayeeName,
    settings.restaurantName,
    paymentBreakdown.upiAmount,
    settleTargetOrder,
  ]);

  function clearDraftCart() {
    setCartLines([]);
    setEditingLineId(null);
    setEditPriceInput("");
    setEditNoteInput("");
    if (!linkedReservation) {
      setCustomerName("");
      setCustomerPhone("");
    }
    setSalesChannel("Direct Counter");
    setExternalOrderRef("");
    setOrderNotes("");
    setDiscountType("none");
    setDiscountInput("");
    setErrorMessage("");
  }

  function openLineEditor(line: PosCartLine) {
    if (editingLineId === line.lineId) {
      setEditingLineId(null);
      return;
    }
    setEditingLineId(line.lineId);
    setEditPriceInput(String(line.unitPrice));
    setEditNoteInput(line.note ?? "");
    setErrorMessage("");
  }

  function openOrderSlipModal(
    order: Order,
    mode: "bill" | "kot",
    batchId?: string,
    autoPrint = false,
  ) {
    setActiveOrderSlipMode(mode);
    setActiveKotBatchId(batchId);
    setAutoPrintOrderSlip(autoPrint);
    setActiveOrderSlip(order);
  }

  function applyLineEditorCommit(lineId: string, roundedPrice: number, trimmedNote: string) {
    setCartLines((prev) =>
      prev.map((l) =>
        l.lineId === lineId
          ? {
              ...l,
              unitPrice: roundedPrice,
              note: trimmedNote || undefined,
            }
          : l,
      ),
    );
    setEditingLineId(null);
    setErrorMessage("");
  }

  function saveLineEditor(lineId: string) {
    const parsedPrice = Number(editPriceInput);
    if (!Number.isFinite(parsedPrice) || parsedPrice < 0) {
      setErrorMessage("Item price must be ₹0 or greater.");
      return;
    }
    const roundedPrice = Math.round(parsedPrice * 100) / 100;
    const trimmedNote = editNoteInput.trim();
    const targetLine = cartLines.find((l) => l.lineId === lineId);
    const catalogItem = targetLine ? getItemById(targetLine.menuItemId) : undefined;
    const standardPrice = catalogItem
      ? Number(catalogItem.price)
      : targetLine?.originalUnitPrice ?? targetLine?.unitPrice ?? roundedPrice;
    const isPriceChanged = Math.abs(roundedPrice - standardPrice) > 0.005;

    applyLineEditorCommit(lineId, roundedPrice, trimmedNote);

    if (isPriceChanged && user?.uid) {
      const impact = targetLine
        ? (roundedPrice - standardPrice) * targetLine.quantity
        : 0;
      void recordSecurityAuditLog({
        actionType: "price-override",
        severity: roundedPrice < standardPrice ? "warning" : "info",
        summary: `Price override on "${targetLine?.name || "Item"}": ${formatCurrency(standardPrice)} → ${formatCurrency(roundedPrice)} (Qty ${targetLine?.quantity ?? 1})`,
        reason: trimmedNote || "POS line price adjusted",
        amountImpact: impact,
        beforeSnapshot: `${formatCurrency(standardPrice)}`,
        afterSnapshot: `${formatCurrency(roundedPrice)}`,
        actorUid: user.uid,
        actorEmail: user.email,
        actorRole: role === "kitchen" ? "kitchen" : role === "admin" ? "admin" : "staff",
        verifiedByAdmin: role === "admin",
        adminVerifierLabel: `Staff: ${user.email || "Staff"}`,
      });
    }
  }

  function addTileToCart(item: MenuItem) {
    setErrorMessage("");
    setStatusNotice("");
    const isCatDisabled = (settings.disabledCategories ?? []).some(
      (c) => c.trim().toLowerCase() === item.category.trim().toLowerCase(),
    );
    if (!item.isAvailable || isCatDisabled) return;

    const inv = getInventoryForItem(item.id);
    const trackedStock = inv?.trackInventory
      ? Math.max(0, inv.stockQuantity)
      : null;

    setCartLines((previous) => {
      const currentQty = previous.reduce(
        (sum, line) => (line.menuItemId === item.id ? sum + line.quantity : sum),
        0,
      );
      if (trackedStock !== null && currentQty >= trackedStock) {
        setErrorMessage(
          trackedStock <= 0
            ? `"${item.name}" is out of stock.`
            : `Only ${trackedStock} ${inv?.unit || "pcs"} left for "${item.name}".`,
        );
        return previous;
      }

      const existingIdx = previous.findIndex(
        (line) => line.menuItemId === item.id,
      );
      if (existingIdx >= 0) {
        return previous.map((line, idx) =>
          idx === existingIdx ? { ...line, quantity: line.quantity + 1 } : line,
        );
      }

      return [
        ...previous,
        {
          lineId: item.id,
          menuItemId: item.id,
          name: item.name,
          category: item.category,
          subCategory: item.subCategory,
          barcode: item.barcode,
          shortCode: item.shortCode,
          originalUnitPrice: item.price,
          unitPrice: item.price,
          quantity: 1,
        },
      ];
    });
  }

  function updateLineQty(lineId: string, nextQty: number) {
    setErrorMessage("");
    if (nextQty <= 0) {
      setCartLines((prev) => prev.filter((l) => l.lineId !== lineId));
      return;
    }

    const target = cartLines.find((l) => l.lineId === lineId);
    if (!target) return;

    const inv = getInventoryForItem(target.menuItemId);
    const trackedStock = inv?.trackInventory
      ? Math.max(0, inv.stockQuantity)
      : null;
    if (trackedStock !== null && nextQty > trackedStock) {
      setErrorMessage(
        `Only ${trackedStock} ${inv?.unit || "pcs"} left for "${target.name}".`,
      );
      return;
    }

    setCartLines((prev) =>
      prev.map((l) => (l.lineId === lineId ? { ...l, quantity: nextQty } : l)),
    );
  }

  function selectTableFromFloor(tableId: string) {
    if (linkedReservation) return;
    setSelectedTableId(tableId);
    setSelectedPickupOrderId("");
    setSelectedRoomOrderId("");
    setEditingRunningKey(null);
    setServiceMode("dine-in");
    setShowTablesGrid(false);
    setErrorMessage("");
    setStatusNotice("");
  }

  function selectPickupFromFloor(orderId: string) {
    if (linkedReservation) return;
    setSelectedPickupOrderId(orderId);
    setSelectedRoomOrderId("");
    setSelectedTableId("");
    setEditingRunningKey(null);
    setServiceMode("pickup");
    setShowTablesGrid(false);
    setErrorMessage("");
    setStatusNotice("");
  }

  function selectRoomFromFloor(orderId: string) {
    if (linkedReservation) return;
    setSelectedRoomOrderId(orderId);
    setSelectedPickupOrderId("");
    setSelectedTableId("");
    setEditingRunningKey(null);
    setServiceMode("room-service");
    setShowTablesGrid(false);
    setErrorMessage("");
    setStatusNotice("");
  }

  function handleHoldCurrentBill() {
    setErrorMessage("");
    if (cartLines.length === 0) {
      setErrorMessage("Add at least one item before holding an order.");
      return;
    }

    const nextNum = heldBills.length + 1;
    const holdCode = `H-${String(nextNum).padStart(2, "0")}`;
    const nextRecord: HeldBillRecord = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      label: holdCode,
      serviceMode: effectiveServiceMode,
      selectedTableId:
        effectiveServiceMode === "dine-in" ? selectedTableId || undefined : undefined,
      customerName: customerName.trim(),
      customerPhone: customerPhone.trim(),
      orderNotes: orderNotes.trim(),
      discountType,
      discountInput,
      partySize,
      items: cartLines,
      totalAmount: payableDraftTotal,
      heldAt: new Date().toISOString(),
    };

    const updated = [nextRecord, ...heldBills];
    setHeldBills(updated);
    persistHeldBills(updated);
    clearDraftCart();
    setShowTablesGrid(true);
    setStatusNotice(
      `Order held as ${holdCode} (${nextRecord.items.reduce(
        (s, l) => s + l.quantity,
        0,
      )} items · ${formatCurrency(nextRecord.totalAmount)}). Tap its card above to resume anytime.`,
    );
  }

  function handleResumeHeldBill(held: HeldBillRecord) {
    if (
      cartLines.length > 0 &&
      !window.confirm(
        "Current cart already has items. Replace current cart with this Held Bill?",
      )
    ) {
      return;
    }

    setServiceMode(held.serviceMode);
    if (held.selectedTableId) {
      setSelectedTableId(held.selectedTableId);
    }
    setSelectedPickupOrderId("");
    setCustomerName(held.customerName);
    setCustomerPhone(held.customerPhone);
    setOrderNotes(held.orderNotes);
    setDiscountType(held.discountType);
    setDiscountInput(held.discountInput);
    setPartySize(held.partySize || 2);
    setCartLines(held.items);
    setEditingLineId(null);

    const remaining = heldBills.filter((b) => b.id !== held.id);
    setHeldBills(remaining);
    persistHeldBills(remaining);
    setShowTablesGrid(false);
    setErrorMessage("");
    setStatusNotice(`Resumed Held Bill ${held.label}.`);
  }

  function handleDeleteHeldBill(heldId: string) {
    const targetHeld = heldBills.find((b) => b.id === heldId);
    const remaining = heldBills.filter((b) => b.id !== heldId);
    setHeldBills(remaining);
    persistHeldBills(remaining);
    setStatusNotice("Removed held bill.");
    if (targetHeld && user?.uid) {
      void recordSecurityAuditLog({
        actionType: "held-bill-discard",
        severity: "warning",
        summary: `Discarded Held Bill ${targetHeld.label} (${targetHeld.items.reduce((s, l) => s + l.quantity, 0)} items · ${formatCurrency(targetHeld.totalAmount)})`,
        amountImpact: -targetHeld.totalAmount,
        actorUid: user.uid,
        actorEmail: user.email,
        actorRole: role === "admin" ? "admin" : "staff",
        verifiedByAdmin: role === "admin",
      });
    }
  }

  function addItemByBarcodeValue(rawCode: string): boolean {
    const match = findMenuItemByBarcodeOrCode(menuItems, rawCode);
    if (!match) return false;
    if (!match.isAvailable) {
      setErrorMessage(`"${match.name}" is currently paused/unavailable.`);
      return true;
    }
    addTileToCart(match);
    setStatusNotice(
      `Scanned "${match.name}" (${match.barcode || match.shortCode || match.id}) +1.`,
    );
    return true;
  }

  function handleSearchKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key !== "Enter") return;
    const raw = searchQuery.trim();
    if (!raw) return;

    if (addItemByBarcodeValue(raw)) {
      e.preventDefault();
      setSearchQuery("");
      setSearchFocused(false);
      return;
    }

    const availableMatches = filteredProducts.filter((item) => item.isAvailable);
    if (availableMatches.length === 1) {
      e.preventDefault();
      addTileToCart(availableMatches[0]);
      setStatusNotice(`Added "${availableMatches[0].name}" +1.`);
      setSearchQuery("");
      setSearchFocused(false);
    }
  }

  useEffect(() => {
    if (!scanModalOpen) return;

    let stopped = false;
    let stream: MediaStream | null = null;
    let timerId: number | null = null;

    type BarcodeDetectorInstance = {
      detect: (
        source: HTMLVideoElement | HTMLCanvasElement,
      ) => Promise<Array<{ rawValue?: string }>>;
    };
    type BarcodeDetectorCtor = {
      new (opts?: { formats?: string[] }): BarcodeDetectorInstance;
      getSupportedFormats?: () => Promise<string[]>;
    };

    const DetectorCtor = (
      window as unknown as { BarcodeDetector?: BarcodeDetectorCtor }
    ).BarcodeDetector;

    async function startCamera() {
      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraScanStatus(
          "Camera access is unavailable. Use USB barcode scanner or type code below.",
        );
        return;
      }

      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: "environment" },
            width: { ideal: 1280 },
            height: { ideal: 720 },
          },
          audio: false,
        });
        if (stopped || !scanVideoRef.current) return;
        scanVideoRef.current.srcObject = stream;
        await scanVideoRef.current.play();

        let nativeDetector: BarcodeDetectorInstance | null = null;
        if (DetectorCtor) {
          try {
            const desired = [
              "qr_code",
              "ean_13",
              "ean_8",
              "code_128",
              "code_39",
              "upc_a",
              "upc_e",
            ];
            const supported = DetectorCtor.getSupportedFormats
              ? await DetectorCtor.getSupportedFormats()
              : desired;
            const validFormats = desired.filter((fmt) =>
              supported.includes(fmt),
            );
            nativeDetector =
              validFormats.length > 0
                ? new DetectorCtor({ formats: validFormats })
                : new DetectorCtor();
          } catch {
            nativeDetector = null;
          }
        }

        // Load ZXing reader dynamically for universal QR + 1D barcode camera support across all browsers
        let zxingDecodeCanvas: ((canvas: HTMLCanvasElement, tryRotated: boolean) => string) | null =
          null;

        try {
          const zxing = await import("@zxing/library");
          if (stopped) return;
          const hints = new Map();
          hints.set(zxing.DecodeHintType.TRY_HARDER, true);
          hints.set(zxing.DecodeHintType.POSSIBLE_FORMATS, [
            zxing.BarcodeFormat.QR_CODE,
            zxing.BarcodeFormat.CODE_128,
            zxing.BarcodeFormat.CODE_39,
            zxing.BarcodeFormat.EAN_13,
            zxing.BarcodeFormat.EAN_8,
            zxing.BarcodeFormat.UPC_A,
            zxing.BarcodeFormat.UPC_E,
          ]);
          const reader = new zxing.MultiFormatReader();
          reader.setHints(hints);

          const roiCanvas = document.createElement("canvas");
          const roiCtx = roiCanvas.getContext("2d", { willReadFrequently: true });

          const tryDecodeTarget = (targetCanvas: HTMLCanvasElement): string => {
            const luminanceSource = new zxing.HTMLCanvasElementLuminanceSource(
              targetCanvas,
            );
            try {
              const hybridBitmap = new zxing.BinaryBitmap(
                new zxing.HybridBinarizer(luminanceSource),
              );
              const hit = reader.decode(hybridBitmap).getText()?.trim() ?? "";
              if (hit) return hit;
            } catch {
              // Retry with GlobalHistogramBinarizer for glare/low-contrast screens
            }
            try {
              const globalBitmap = new zxing.BinaryBitmap(
                new zxing.GlobalHistogramBinarizer(luminanceSource),
              );
              return reader.decode(globalBitmap).getText()?.trim() ?? "";
            } catch {
              return "";
            }
          };

          zxingDecodeCanvas = (srcCanvas: HTMLCanvasElement, tryRotated: boolean) => {
            const fullHit = tryDecodeTarget(srcCanvas);
            if (fullHit) return fullHit;

            if (!roiCtx) return "";
            const roiW = Math.max(160, Math.round(srcCanvas.width * 0.8));
            const roiH = Math.max(120, Math.round(srcCanvas.height * 0.56));
            const sx = Math.floor((srcCanvas.width - roiW) / 2);
            const sy = Math.floor((srcCanvas.height - roiH) / 2);

            if (roiCanvas.width !== roiW || roiCanvas.height !== roiH) {
              roiCanvas.width = roiW;
              roiCanvas.height = roiH;
            }
            roiCtx.drawImage(srcCanvas, sx, sy, roiW, roiH, 0, 0, roiW, roiH);
            const roiHit = tryDecodeTarget(roiCanvas);
            if (roiHit) return roiHit;

            if (tryRotated) {
              roiCanvas.width = roiH;
              roiCanvas.height = roiW;
              roiCtx.save();
              roiCtx.translate(roiH / 2, roiW / 2);
              roiCtx.rotate(Math.PI / 2);
              roiCtx.drawImage(
                srcCanvas,
                sx,
                sy,
                roiW,
                roiH,
                -roiW / 2,
                -roiH / 2,
                roiW,
                roiH,
              );
              roiCtx.restore();
              return tryDecodeTarget(roiCanvas);
            }
            return "";
          };
        } catch {
          // Native detector will still run if available
        }

        if (!nativeDetector && !zxingDecodeCanvas) {
          setCameraScanStatus(
            "Live camera detection is unavailable in this browser. Type or scan with a USB scanner below.",
          );
          return;
        }

        setCameraScanStatus("Point camera at item barcode or QR code...");

        const canvas = document.createElement("canvas");
        const ctx = canvas.getContext("2d", { willReadFrequently: true });
        let lastCode = "";
        let lastTime = 0;
        let frameCounter = 0;

        const scheduleNext = () => {
          if (!stopped) {
            timerId = window.setTimeout(() => void tick(), 160);
          }
        };

        const tick = async () => {
          if (stopped || !scanVideoRef.current) return;
          const video = scanVideoRef.current;

          if (video.readyState < 2 || video.videoWidth <= 0 || video.videoHeight <= 0) {
            scheduleNext();
            return;
          }

          frameCounter += 1;
          let detectedCode = "";

          if (nativeDetector) {
            try {
              const found = await nativeDetector.detect(video);
              detectedCode = found[0]?.rawValue?.trim() ?? "";
            } catch {
              // Fall through to canvas ZXing decode
            }
          }

          if (!detectedCode && zxingDecodeCanvas && ctx) {
            try {
              const targetW = Math.min(1600, video.videoWidth);
              const targetH = Math.round(
                (video.videoHeight / video.videoWidth) * targetW,
              );
              if (canvas.width !== targetW || canvas.height !== targetH) {
                canvas.width = targetW;
                canvas.height = targetH;
              }
              ctx.drawImage(video, 0, 0, targetW, targetH);
              detectedCode = zxingDecodeCanvas(canvas, frameCounter % 2 === 0);
            } catch {
              // No barcode/QR in current frame
            }
          }

          if (
            detectedCode &&
            (detectedCode !== lastCode || Date.now() - lastTime > 1800)
          ) {
            lastCode = detectedCode;
            lastTime = Date.now();
            if (addItemByBarcodeValue(detectedCode)) {
              setScanModalOpen(false);
              return;
            }
            setCameraScanStatus(`Scanned "${detectedCode}" — no matching menu item found.`);
          }

          scheduleNext();
        };

        scheduleNext();
      } catch {
        setCameraScanStatus(
          "Camera permission denied or unavailable. Enter/scan barcode manually below.",
        );
      }
    }

    void startCamera();

    return () => {
      stopped = true;
      if (timerId !== null) window.clearTimeout(timerId);
      if (stream) {
        stream.getTracks().forEach((t) => t.stop());
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scanModalOpen]);

  function openRunningItemEditor(
    key: string,
    qty: number,
    unitPrice: number,
    note?: string,
  ) {
    if (editingRunningKey === key) {
      setEditingRunningKey(null);
      return;
    }
    setEditingRunningKey(key);
    setRunningEditQty(String(qty));
    setRunningEditPrice(String(unitPrice));
    setRunningEditNote(note ?? "");
    setErrorMessage("");
  }

  async function executeSaveRunningItem(
    params: {
      orderId: string;
      targetType: "original" | "batch";
      batchId?: string;
      itemIndex: number;
    },
    parsedQty: number,
    parsedPrice: number,
    staffLog: StaffReasonResult,
  ) {
    setIsBusy(true);
    setErrorMessage("");
    try {
      const targetOrder = orders.find((o) => o.id === params.orderId);
      const targetItem =
        params.targetType === "batch"
          ? targetOrder?.additionalBatches
              ?.find((b) => b.id === params.batchId)
              ?.items[params.itemIndex]
          : targetOrder?.items[params.itemIndex];
      const prevQty = targetItem?.quantity ?? 0;
      const prevPrice = targetItem?.unitPrice ?? 0;
      const nextPrice = Math.round(parsedPrice * 100) / 100;
      const nowIso = new Date().toISOString();

      await modifyRunningOrderItem({
        orderId: params.orderId,
        targetType: params.targetType,
        batchId: params.batchId,
        itemIndex: params.itemIndex,
        quantity: parsedQty,
        unitPrice: nextPrice,
        specialInstructions: runningEditNote.trim() || undefined,
        staffName: staffLog.staffName,
        adminVerification: {
          verifiedByAdmin: role === "admin",
          adminVerifierLabel: `Staff: ${staffLog.staffName}`,
          reason: staffLog.reason,
          verifiedAt: nowIso,
        },
      });

      if (user?.uid) {
        const amountImpact =
          (parsedQty <= 0 ? 0 : nextPrice * parsedQty) - prevPrice * prevQty;
        await recordSecurityAuditLog({
          actionType:
            parsedQty <= 0
              ? "submitted-bill-item-remove"
              : "submitted-bill-edit",
          severity: parsedQty <= 0 || amountImpact < 0 ? "warning" : "info",
          summary:
            parsedQty <= 0
              ? `Removed "${targetItem?.name || "Item"}" by ${staffLog.staffName} from submitted Order #${params.orderId}`
              : `Edited "${targetItem?.name || "Item"}" by ${staffLog.staffName} on submitted Order #${params.orderId} (${prevQty}x ${formatCurrency(prevPrice)} → ${parsedQty}x ${formatCurrency(nextPrice)})`,
          reason: staffLog.reason,
          orderId: params.orderId,
          amountImpact,
          beforeSnapshot: `${prevQty}x @ ${formatCurrency(prevPrice)}`,
          afterSnapshot:
            parsedQty <= 0 ? "Removed" : `${parsedQty}x @ ${formatCurrency(nextPrice)}`,
          actorUid: user.uid,
          actorEmail: user.email,
          actorRole: role === "admin" ? "admin" : "staff",
          verifiedByAdmin: role === "admin",
          adminVerifierLabel: `Staff: ${staffLog.staffName}`,
        });
      }

      setEditingRunningKey(null);
      setStatusNotice(
        parsedQty <= 0
          ? `Item removed from Order #${params.orderId} (logged by ${staffLog.staffName}).`
          : `Order #${params.orderId} item updated (logged by ${staffLog.staffName}).`,
      );
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : "Could not update running order item.",
      );
    } finally {
      setIsBusy(false);
    }
  }

  async function handleSaveRunningItem(params: {
    orderId: string;
    targetType: "original" | "batch";
    batchId?: string;
    itemIndex: number;
  }) {
    const parsedQty = Math.floor(Number(runningEditQty) || 0);
    const parsedPrice = Number(runningEditPrice);
    if (!Number.isFinite(parsedPrice) || parsedPrice < 0) {
      setErrorMessage("Item price must be ₹0 or greater.");
      return;
    }

    const targetOrder = orders.find((o) => o.id === params.orderId);
    const targetItem =
      params.targetType === "batch"
        ? targetOrder?.additionalBatches
            ?.find((b) => b.id === params.batchId)
            ?.items[params.itemIndex]
        : targetOrder?.items[params.itemIndex];

    setPendingStaffReasonAction({
      title:
        parsedQty <= 0
          ? "Remove Billed Item — Staff Reason Required"
          : "Edit Billed Item — Staff Reason Required",
      actionSummary:
        parsedQty <= 0
          ? `Remove "${targetItem?.name || "Item"}" from submitted Order #${params.orderId}`
          : `Edit "${targetItem?.name || "Item"}" on Order #${params.orderId} (Qty ${targetItem?.quantity ?? 1} → ${parsedQty}, Price ${formatCurrency(targetItem?.unitPrice ?? 0)} → ${formatCurrency(parsedPrice)})`,
      defaultReason: runningEditNote.trim(),
      onApprove: async (staffLog) => {
        await executeSaveRunningItem(params, parsedQty, parsedPrice, staffLog);
      },
    });
  }

  async function executeRemoveRunningItem(
    params: {
      orderId: string;
      targetType: "original" | "batch";
      batchId?: string;
      itemIndex: number;
      itemName: string;
    },
    staffLog: StaffReasonResult,
  ) {
    setIsBusy(true);
    setErrorMessage("");
    try {
      const targetOrder = orders.find((o) => o.id === params.orderId);
      const targetItem =
        params.targetType === "batch"
          ? targetOrder?.additionalBatches
              ?.find((b) => b.id === params.batchId)
              ?.items[params.itemIndex]
          : targetOrder?.items[params.itemIndex];
      const removedValue =
        (targetItem?.unitPrice ?? 0) * (targetItem?.quantity ?? 1);
      const nowIso = new Date().toISOString();

      await modifyRunningOrderItem({
        orderId: params.orderId,
        targetType: params.targetType,
        batchId: params.batchId,
        itemIndex: params.itemIndex,
        quantity: 0,
        staffName: staffLog.staffName,
        adminVerification: {
          verifiedByAdmin: role === "admin",
          adminVerifierLabel: `Staff: ${staffLog.staffName}`,
          reason: staffLog.reason,
          verifiedAt: nowIso,
        },
      });

      if (user?.uid) {
        await recordSecurityAuditLog({
          actionType: "submitted-bill-item-remove",
          severity: "warning",
          summary: `Removed "${params.itemName}" (${targetItem?.quantity ?? 1}x) by ${staffLog.staffName} from submitted Order #${params.orderId}`,
          reason: staffLog.reason,
          orderId: params.orderId,
          amountImpact: -removedValue,
          beforeSnapshot: `${targetItem?.quantity ?? 1}x @ ${formatCurrency(targetItem?.unitPrice ?? 0)}`,
          afterSnapshot: "Removed",
          actorUid: user.uid,
          actorEmail: user.email,
          actorRole: role === "admin" ? "admin" : "staff",
          verifiedByAdmin: role === "admin",
          adminVerifierLabel: `Staff: ${staffLog.staffName}`,
        });
      }

      if (editingRunningKey) setEditingRunningKey(null);
      setStatusNotice(
        `Removed "${params.itemName}" from Order #${params.orderId} (logged by ${staffLog.staffName}).`,
      );
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : "Could not remove running item.",
      );
    } finally {
      setIsBusy(false);
    }
  }

  async function handleRemoveRunningItem(params: {
    orderId: string;
    targetType: "original" | "batch";
    batchId?: string;
    itemIndex: number;
    itemName: string;
  }) {
    const targetOrder = orders.find((o) => o.id === params.orderId);
    const targetItem =
      params.targetType === "batch"
        ? targetOrder?.additionalBatches
            ?.find((b) => b.id === params.batchId)
            ?.items[params.itemIndex]
        : targetOrder?.items[params.itemIndex];
    const removedValue =
      (targetItem?.unitPrice ?? 0) * (targetItem?.quantity ?? 1);

    setPendingStaffReasonAction({
      title: "Remove Billed Item — Staff Reason Required",
      actionSummary: `Remove "${params.itemName}" (${targetItem?.quantity ?? 1}x · ${formatCurrency(removedValue)}) from submitted Order #${params.orderId}`,
      onApprove: async (staffLog) => {
        await executeRemoveRunningItem(params, staffLog);
      },
    });
  }

  // Open pre-submit KOT review & edit modal before saving / printing
  function handleSaveOrderOrKot() {
    setErrorMessage("");
    setStatusNotice("");

    if (!user?.uid) {
      setErrorMessage("Please sign in as Staff to place or update orders.");
      return;
    }
    if (cartLines.length === 0) {
      setErrorMessage("Select at least one menu item first.");
      return;
    }
    if (effectiveServiceMode === "dine-in" && !effectiveTableId) {
      setErrorMessage("Please select a table from the Floor Grid first.");
      setShowTablesGrid(true);
      return;
    }
    if (effectiveServiceMode === "room-service" && !activeRoomOrder) {
      setErrorMessage(
        "Select a running Room Service order from the Floor Grid first (customers initiate Room orders by scanning the Room QR).",
      );
      setTableFilter("room-service");
      setShowTablesGrid(true);
      return;
    }
    if (
      effectiveServiceMode === "waiting-lounge" &&
      (!Number.isInteger(partySize) || partySize < 1 || partySize > 20)
    ) {
      setErrorMessage("Enter a valid Waiting Lounge party size (1–20).");
      return;
    }

    setKotReviewModalOpen(true);
  }

  // Send KOT for Dine-In (new or running order), Waiting Lounge (auto-queue), or Pick Up order
  async function executeSaveOrderOrKot() {
    setErrorMessage("");
    setStatusNotice("");

    if (!user?.uid) {
      setErrorMessage("Please sign in as Staff to place or update orders.");
      return;
    }
    if (cartLines.length === 0) {
      setErrorMessage("Select at least one menu item first.");
      return;
    }
    if (effectiveServiceMode === "dine-in" && !effectiveTableId) {
      setErrorMessage("Please select a table from the Floor Grid first.");
      setShowTablesGrid(true);
      return;
    }
    if (effectiveServiceMode === "room-service" && !activeRoomOrder) {
      setErrorMessage(
        "Select a running Room Service order from the Floor Grid first (customers initiate Room orders by scanning the Room QR).",
      );
      setTableFilter("room-service");
      setShowTablesGrid(true);
      return;
    }
    if (
      effectiveServiceMode === "waiting-lounge" &&
      (!Number.isInteger(partySize) || partySize < 1 || partySize > 20)
    ) {
      setErrorMessage("Enter a valid Waiting Lounge party size (1–20).");
      return;
    }

    setIsBusy(true);
    try {
      const orderItemsPayload = cartLines.map((line) => ({
        menuItemId: line.menuItemId,
        name: line.name,
        category: line.category,
        basePrice:
          getItemById(line.menuItemId)?.price ??
          line.originalUnitPrice ??
          line.unitPrice,
        customizations: [],
        unitPrice: line.unitPrice,
        quantity: line.quantity,
        specialInstructions: line.note,
      }));

      // Occupied Dine-In table, running Pick Up order, or running Room Service order -> add KOT batch
      if (
        (effectiveServiceMode === "dine-in" ||
          effectiveServiceMode === "pickup" ||
          effectiveServiceMode === "room-service") &&
        activeRunningOrder
      ) {
        const addedBatch = await addItemsToOrder(activeRunningOrder.id, {
          items: orderItemsPayload,
          paymentMethod: "counter",
          ...(effectiveServiceMode === "dine-in"
            ? { serviceType: "dine-in" as const }
            : effectiveServiceMode === "pickup"
              ? { serviceType: "takeaway" as const }
              : {}),
          sendToKitchenImmediately: true,
        });

        if (!addedBatch) {
          throw new Error("Could not add KOT batch to this order.");
        }

        const kotOrderSnapshot: Order = {
          ...activeRunningOrder,
          additionalBatches: [...(activeRunningOrder.additionalBatches ?? []), addedBatch],
        };
        clearDraftCart();
        openOrderSlipModal(kotOrderSnapshot, "kot", addedBatch.id, false);
        setStatusNotice(
          effectiveServiceMode === "dine-in"
            ? `KOT sent to Kitchen for Table ${selectedTable?.number ?? ""} (Order #${activeRunningOrder.id}).`
            : effectiveServiceMode === "room-service"
              ? `KOT sent to Kitchen for ${activeRunningOrder.roomServiceName || "Room Service"} (Order #${activeRunningOrder.id}).`
              : `KOT sent to Kitchen for Pick Up Order #${activeRunningOrder.id}.`,
        );
        return;
      }

      const resolvedOrderType =
        effectiveServiceMode === "dine-in"
          ? "dine-in"
          : effectiveServiceMode === "waiting-lounge"
            ? "waiting-lounge"
            : "takeaway";

      const resolvedCustomerName =
        customerName.trim() ||
        linkedReservation?.customerName?.trim() ||
        (effectiveServiceMode === "dine-in" && selectedTable
          ? `Table ${selectedTable.number} Guest`
          : effectiveServiceMode === "waiting-lounge"
            ? "Waiting Lounge Guest"
            : "Pick Up Guest");

      const created = await createOrder({
        ownerUid: user.uid,
        customer: {
          name: resolvedCustomerName,
          phone:
            customerPhone.trim() ||
            linkedReservation?.customerPhone?.trim() ||
            undefined,
        },
        items: orderItemsPayload,
        type: resolvedOrderType,
        paymentMethod: "counter",
        orderNotes: orderNotes.trim() || undefined,
        tableId: effectiveServiceMode === "dine-in" ? effectiveTableId : undefined,
        reservationId:
          effectiveServiceMode === "dine-in" && linkedReservation
            ? linkedReservation.id
            : undefined,
        sendToKitchenImmediately: true,
      });

      if (!created) {
        throw new Error(
          "Order creation failed. Check table, reservation, or stock availability.",
        );
      }

      if (resolvedOrderType === "waiting-lounge") {
        try {
          const entry = addToQueue({
            customerId: created.customerId ?? `guest-${created.id}`,
            orderId: created.id,
            order: created,
            partySize,
            notifyWhenReady: true,
          });
          clearDraftCart();
          openOrderSlipModal(created, "kot", undefined, false);
          setStatusNotice(
            `Waiting Lounge Order #${created.id} created & KOT sent to Kitchen (Queue ${entry.queueToken})!`,
          );
          return;
        } catch (queueErr) {
          console.error("Waiting queue linking warning:", queueErr);
          clearDraftCart();
          openOrderSlipModal(created, "kot", undefined, false);
          setStatusNotice(
            `Order #${created.id} created, but queue entry could not be added automatically. Check Queue page.`,
          );
          return;
        }
      }

      clearDraftCart();
      openOrderSlipModal(created, "kot", undefined, false);
      setStatusNotice(
        resolvedOrderType === "dine-in"
          ? `KOT Saved & sent to Kitchen! Table ${selectedTable?.number ?? ""} Order #${created.id}${
              linkedReservation ? ` (Reservation #${linkedReservation.id} linked)` : ""
            }.`
          : `Pick Up KOT #${created.id} sent to Kitchen (collect payment at counter).`,
      );
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : "Could not save KOT / Order.",
      );
    } finally {
      setIsBusy(false);
    }
  }

  function openPaymentModal(
    existingOrderToSettle: Order | null,
    includeCartAddOns = false,
  ) {
    setErrorMessage("");
    setStatusNotice("");
    if (!existingOrderToSettle && cartLines.length === 0) {
      setErrorMessage("Add items to the bill before opening payment.");
      return;
    }
    setSettleTargetOrder(existingOrderToSettle);
    setSettleIncludesCartAddOns(
      Boolean(
        existingOrderToSettle && includeCartAddOns && cartLines.length > 0,
      ),
    );
    setPaymentMode("cash");
    setSelectedSettlementPlatform("");
    setSettlementExtraDiscountInput("");
    setSettlementParcelChargeInput("");
    setSettlementCustomizeMsg("");
    setCashTenderedInput("");
    setSplitCashInput("");
    setUpiReferenceInput("");
    setUpiConfirmed(false);
    setSettleModalOpen(true);
  }

  async function executeConfirmedSettlement(shouldPrint: boolean) {
    setErrorMessage("");

    if (paymentBreakdown.upiAmount > 0 && !upiConfirmed) {
      setErrorMessage(
        "Please confirm in the checkbox that the UPI payment was received.",
      );
      return;
    }

    setIsBusy(true);
    try {
      // Settling a running Dine-In order (optionally attaching counter add-ons first)
      if (settleTargetOrder) {
        const attachingAddOns = settleIncludesCartAddOns && cartLines.length > 0;
        let attachedBatchSnapshot: OrderAdditionBatch | null = null;
        if (attachingAddOns) {
          const addOnsPayload = cartLines.map((line) => ({
            menuItemId: line.menuItemId,
            name: line.name,
            category: line.category,
            basePrice:
              getItemById(line.menuItemId)?.price ??
              line.originalUnitPrice ??
              line.unitPrice,
            customizations: [],
            unitPrice: line.unitPrice,
            quantity: line.quantity,
            specialInstructions: line.note,
          }));
          const addedBatch = await addItemsToOrder(settleTargetOrder.id, {
            items: addOnsPayload,
            paymentMethod: "counter",
            ...(settleTargetOrder.type === "dine-in"
              ? { serviceType: "dine-in" as const }
              : settleTargetOrder.type === "takeaway"
                ? { serviceType: "takeaway" as const }
                : {}),
            sendToKitchenImmediately: true,
          });
          if (!addedBatch) {
            throw new Error(
              "Could not attach counter items to this table order.",
            );
          }
          attachedBatchSnapshot = addedBatch;
        }

        const pendingDueAfterAttach =
          getOrderPendingDueTotal(settleTargetOrder) +
          (attachingAddOns && attachedBatchSnapshot
            ? attachedBatchSnapshot.totalAmount
            : 0);

        if (pendingDueAfterAttach > 0) {
          if (paymentMode === "split") {
            const ok = await confirmSplitPayment(settleTargetOrder.id, {
              cashAmount: paymentBreakdown.cashAmount,
              upiAmount: paymentBreakdown.upiAmount,
              upiReference: upiReferenceInput.trim() || undefined,
            });
            if (!ok) {
              throw new Error("Could not verify split payment on this order.");
            }
          } else {
            const ok = await confirmPayment(settleTargetOrder.id, {
              amountReceived: Math.max(settlementTargetTotal, pendingDueAfterAttach),
              settleAllUnpaidBatches: true,
              transactionReference: upiReferenceInput.trim() || undefined,
              ...(selectedSettlementPlatform
                ? {
                    salesChannel: selectedSettlementPlatform,
                    externalOrderRef: upiReferenceInput.trim() || undefined,
                    notes: `Settled via ${selectedSettlementPlatform}`,
                  }
                : {}),
            });
            if (!ok) {
              throw new Error("Could not verify payment on this order.");
            }
          }
        }

        const released = await completeOrderForTableRelease(settleTargetOrder.id);
        if (!released) {
          throw new Error(
            "Payment was recorded, but the table release step did not finish. Check Tables page.",
          );
        }

        const latestSnapshotBase =
          orders.find((o) => o.id === settleTargetOrder.id) ?? settleTargetOrder;
        const settledSlipOrder: Order = {
          ...latestSnapshotBase,
          status: "completed",
          paymentStatus: "paid",
          isSplitPayment:
            paymentMode === "split" || latestSnapshotBase.isSplitPayment,
          collectedAmount:
            settlementTargetTotal > 0
              ? settlementTargetTotal
              : latestSnapshotBase.collectedAmount ?? latestSnapshotBase.totalAmount,
          additionalBatches: [
            ...(latestSnapshotBase.additionalBatches ?? []),
            ...(attachedBatchSnapshot
              ? [{ ...attachedBatchSnapshot, paymentStatus: "paid" as const, status: "served" as const }]
              : []),
          ].map((b) =>
            b.status === "cancelled"
              ? b
              : { ...b, paymentStatus: "paid" as const, status: "served" as const },
          ),
        };

        if (attachingAddOns) {
          clearDraftCart();
        }
        if (selectedPickupOrderId === settleTargetOrder.id) {
          setSelectedPickupOrderId("");
        }
        if (selectedRoomOrderId === settleTargetOrder.id) {
          setSelectedRoomOrderId("");
        }
        setSettleModalOpen(false);
        setSettleTargetOrder(null);
        setSettleIncludesCartAddOns(false);
        openOrderSlipModal(settledSlipOrder, "bill", undefined, shouldPrint);
        setStatusNotice(
          settleTargetOrder.type === "dine-in"
            ? `Order #${settleTargetOrder.id}${
                attachingAddOns ? " + counter items" : ""
              } settled & Table ${
                getTableById(settleTargetOrder.tableId ?? "")?.number ?? ""
              } moved to Cleaning (auto-available in ${
                Math.max(1, Number(settings.cleaningDurationMinutes) || 5)
              } mins)!`
            : settleTargetOrder.type === "room-service"
              ? `Room Order #${settleTargetOrder.id} (${
                  settleTargetOrder.roomServiceName || "Partner Room"
                }) settled & Room QR unlocked!`
              : `Pick Up Order #${settleTargetOrder.id} settled & completed!`,
        );
        return;
      }

      // Instant Quick Bill / Counter settlement via POS transaction
      const resolvedChannel =
        selectedSettlementPlatform ||
        (effectiveServiceMode === "quick-bill" ? salesChannel : "Direct Counter");
      const useCombinedFixed = settlementExtraDiscount > 0;
      const completedTx = await createPosSale({
        customerName:
          customerName.trim() ||
          (effectiveServiceMode === "pickup"
            ? "Pick Up Customer"
            : "Walk-in Customer"),
        customerPhone: customerPhone.trim() || undefined,
        salesChannel: resolvedChannel,
        externalOrderRef:
          resolvedChannel !== "Direct Counter"
            ? (externalOrderRef.trim() || upiReferenceInput.trim()) || undefined
            : undefined,
        items: effectiveQuickSettlementLines,
        discountType: useCombinedFixed
          ? "fixed"
          : effectiveServiceMode === "quick-bill"
            ? discountType
            : "none",
        discountValue: useCombinedFixed
          ? Math.round((billTotals.discountAmount + settlementExtraDiscount) * 100) / 100
          : effectiveServiceMode === "quick-bill"
            ? parsedDiscountValue
            : 0,
        discountReason:
          settlementExtraDiscount > 0
            ? "Settlement counter adjustment"
            : undefined,
        gstRate: settings.gstRate,
        paymentMode,
        cashReceived: paymentBreakdown.cashAmount,
        cashTendered:
          paymentMode === "cash" && cashTenderedNum > 0
            ? Math.max(cashTenderedNum, paymentBreakdown.cashAmount)
            : undefined,
        upiReceived: paymentBreakdown.upiAmount,
        upiReference: upiReferenceInput.trim() || undefined,
        upiConfirmedByStaff:
          paymentBreakdown.upiAmount <= 0 ? true : upiConfirmed,
        notes: orderNotes.trim() || undefined,
      });

      if (billTotals.discountAmount > 0 && user?.uid) {
        await recordSecurityAuditLog({
          actionType: "pos-discount",
          severity: "warning",
          summary: `Discount applied on Quick Bill ${completedTx.receiptNumber}: -${formatCurrency(billTotals.discountAmount)}`,
          reason: `${discountType} discount`,
          orderId: completedTx.receiptNumber,
          amountImpact: -billTotals.discountAmount,
          actorUid: user.uid,
          actorEmail: user.email,
          actorRole: role === "admin" ? "admin" : "staff",
          verifiedByAdmin: role === "admin",
          adminVerifierLabel: `Staff: ${user.email || "Staff"}`,
        });
      }

      clearDraftCart();
      setSettleModalOpen(false);
      setActiveReceipt(completedTx);
      setShareFeedback("");
      setStatusNotice(`Bill ${completedTx.receiptNumber} settled successfully!`);
      if (shouldPrint) {
        window.setTimeout(() => window.print(), 250);
      }
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : "Payment settlement failed.",
      );
    } finally {
      setIsBusy(false);
    }
  }

  async function handleConfirmSettlement(shouldPrint: boolean) {
    setErrorMessage("");
    if (paymentBreakdown.upiAmount > 0 && !upiConfirmed) {
      setErrorMessage(
        "Please confirm in the checkbox that the UPI payment was received.",
      );
      return;
    }

    await executeConfirmedSettlement(shouldPrint);
  }

  // Unified Bills list
  const unifiedBills: UnifiedBillRow[] = useMemo(() => {
    const posRows: UnifiedBillRow[] = posTransactions.map((tx) => ({
      id: tx.receiptNumber,
      source: "pos",
      tableOrMode: "Counter Billing",
      orderType: "Quick Bill",
      status: tx.status === "completed" ? "Fulfilled" : tx.status,
      customerName: tx.customerName,
      amount: tx.totalAmount,
      createdAt: tx.createdAt,
      paymentLabel:
        tx.paymentMode === "split"
          ? "Cash + UPI"
          : tx.paymentMode.toUpperCase(),
      cashAmount: tx.cashReceived,
      upiAmount: tx.upiReceived,
      taxAmount: tx.taxAmount,
      items: tx.items.map((item) => ({
        name: item.name,
        quantity: item.quantity,
        unitPrice: item.unitPrice,
      })),
      posTx: tx,
    }));

    const orderRows: UnifiedBillRow[] = orders.map((order) => {
      const table = order.tableId ? getTableById(order.tableId) : undefined;
      const activeBatches = (order.additionalBatches ?? []).filter(
        (b) => b.status !== "cancelled",
      );
      const total =
        (Number(order.totalAmount) || 0) +
        activeBatches.reduce((s, b) => s + (Number(b.totalAmount) || 0), 0);
      const tax =
        (Number(order.taxAmount) || 0) +
        activeBatches.reduce((s, b) => s + (Number(b.taxAmount) || 0), 0);

      const allItems = [
        ...order.items,
        ...activeBatches.flatMap((b) => b.items),
      ].map((i) => ({
        name: i.name,
        quantity: i.quantity,
        unitPrice: i.unitPrice,
      }));

      let cashAmt = 0;
      let upiAmt = 0;
      if (order.paymentStatus === "paid") {
        if (order.isSplitPayment && order.paymentRecords?.length) {
          for (const rec of order.paymentRecords) {
            if (rec.method === "upi") upiAmt += rec.amountReceived;
            else cashAmt += rec.amountReceived;
          }
        } else if (order.paymentMethod === "upi") {
          upiAmt = total;
        } else {
          cashAmt = total;
        }
      }

      return {
        id: order.id,
        source: "order",
        tableOrMode:
          order.type === "dine-in"
            ? table
              ? `Table ${table.number}`
              : "Dine-In"
            : order.type === "room-service"
              ? order.roomServiceName || "Room Service"
              : order.type === "waiting-lounge"
                ? "Waiting Lounge"
                : "Takeaway",
        orderType: order.type.replace("-", " "),
        status: order.status,
        customerName: order.customer.name,
        amount: Math.round(total * 100) / 100,
        createdAt: order.createdAt,
        paymentLabel:
          order.paymentStatus === "paid"
            ? order.isSplitPayment
              ? "Split Paid"
              : order.paymentMethod.toUpperCase()
            : `Pending (${order.paymentMethod.toUpperCase()})`,
        cashAmount: Math.round(cashAmt * 100) / 100,
        upiAmount: Math.round(upiAmt * 100) / 100,
        taxAmount: Math.round(tax * 100) / 100,
        items: allItems,
        order,
      };
    });

    return [...posRows, ...orderRows].sort(
      (a, b) =>
        new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
    );
  }, [posTransactions, orders, getTableById]);

  const todayKey = getLocalDateKey(new Date());

  const filteredBills = useMemo(() => {
    const q = billsSearch.trim().toLowerCase();
    return unifiedBills.filter((bill) => {
      if (billsScope === "today" && getLocalDateKey(bill.createdAt) !== todayKey) {
        return false;
      }
      if (!q) return true;
      return (
        bill.id.toLowerCase().includes(q) ||
        bill.customerName.toLowerCase().includes(q) ||
        bill.tableOrMode.toLowerCase().includes(q)
      );
    });
  }, [unifiedBills, billsScope, billsSearch, todayKey]);

  const selectedBill =
    filteredBills.find((b) => b.id === selectedBillId) ?? filteredBills[0] ?? null;

  const reportData = useMemo(() => {
    const dayBills = unifiedBills.filter(
      (b) =>
        getLocalDateKey(b.createdAt) === reportDate &&
        b.status !== "cancelled" &&
        b.status !== "voided",
    );

    let totalSales = 0;
    let totalCash = 0;
    let totalUpi = 0;
    let totalTax = 0;
    const itemMap = new Map<
      string,
      { name: string; quantity: number; revenue: number }
    >();

    for (const bill of dayBills) {
      totalSales += bill.amount;
      totalCash += bill.cashAmount;
      totalUpi += bill.upiAmount;
      totalTax += bill.taxAmount;

      for (const item of bill.items) {
        const existing = itemMap.get(item.name);
        const lineRev = item.unitPrice * item.quantity;
        if (existing) {
          existing.quantity += item.quantity;
          existing.revenue += lineRev;
        } else {
          itemMap.set(item.name, {
            name: item.name,
            quantity: item.quantity,
            revenue: lineRev,
          });
        }
      }
    }

    const itemsSold = Array.from(itemMap.values()).sort(
      (a, b) => b.revenue - a.revenue,
    );

    let cashSalesOnline = 0;
    let cashSalesPos = 0;
    for (const bill of dayBills) {
      if (bill.source === "pos") cashSalesPos += bill.cashAmount;
      else cashSalesOnline += bill.cashAmount;
    }

    const cashRefundsIssued = refunds
      .filter(
        (r) =>
          r.refundMethod === "cash" &&
          r.status === "completed" &&
          getLocalDateKey(r.completedAt || r.createdAt) === reportDate,
      )
      .reduce((sum, r) => sum + (Number(r.amount) || 0), 0);

    return {
      dayBills,
      totalSales: Math.round(totalSales * 100) / 100,
      totalCash: Math.round(totalCash * 100) / 100,
      cashSalesOnline: Math.round(cashSalesOnline * 100) / 100,
      cashSalesPos: Math.round(cashSalesPos * 100) / 100,
      cashRefundsIssued: Math.round(cashRefundsIssued * 100) / 100,
      totalUpi: Math.round(totalUpi * 100) / 100,
      totalTax: Math.round(totalTax * 100) / 100,
      itemsSold,
    };
  }, [unifiedBills, refunds, reportDate]);

  async function handleSubmitShiftClose() {
    setErrorMessage("");
    setShiftCloseSuccess("");
    if (!user?.uid) {
      setErrorMessage("Sign in as Staff or Admin to submit shift cash count.");
      return;
    }

    const openingCash = Math.max(0, Number(openingCashInput) || 0);
    const actualClosingCash = Number(countedCashInput);
    if (countedCashInput.trim() === "" || !Number.isFinite(actualClosingCash) || actualClosingCash < 0) {
      setErrorMessage("Enter a valid physical counted cash amount (₹0 or greater).");
      return;
    }
    const approvedExpenses = Math.max(0, Number(cashExpensesInput) || 0);
    const cashWithdrawals = Math.max(0, Number(cashWithdrawalInput) || 0);
    const expectedClosingCash =
      Math.round(
        (openingCash +
          reportData.totalCash -
          reportData.cashRefundsIssued -
          approvedExpenses -
          cashWithdrawals) *
          100,
      ) / 100;
    const difference = Math.round((actualClosingCash - expectedClosingCash) * 100) / 100;

    setShiftCloseSaving(true);
    try {
      const saved = await saveCashReconciliationInFirestore(
        {
          shiftDate: reportDate,
          openingCash,
          cashSalesOnline: reportData.cashSalesOnline,
          cashSalesPos: reportData.cashSalesPos,
          totalCashSales: reportData.totalCash,
          cashRefundsIssued: reportData.cashRefundsIssued,
          approvedExpenses,
          cashWithdrawals,
          expectedClosingCash,
          actualClosingCash,
          difference,
          notes: shiftCloseNotes.trim() || undefined,
          staffUid: user.uid,
          staffEmail: user.email,
        },
        db,
      );

      await recordSecurityAuditLog({
        actionType: "cash-drawer-close",
        severity: Math.abs(difference) > 10 ? "critical" : "info",
        summary: `Shift Cash Drawer closed (${saved.id}) — Counted ${formatCurrency(actualClosingCash)} vs Expected ${formatCurrency(expectedClosingCash)} (Diff: ${difference >= 0 ? "+" : "-"}${formatCurrency(Math.abs(difference))})`,
        reason: shiftCloseNotes.trim() || "End-of-shift cash count",
        orderId: saved.id,
        amountImpact: difference,
        beforeSnapshot: `Expected: ${formatCurrency(expectedClosingCash)}`,
        afterSnapshot: `Counted: ${formatCurrency(actualClosingCash)}`,
        actorUid: user.uid,
        actorEmail: user.email,
        actorRole: role === "admin" ? "admin" : "staff",
        verifiedByAdmin: role === "admin",
      });

      setCountedCashInput("");
      setShiftCloseNotes("");
      setShiftCloseSuccess(
        securityConfig.blindCashClosingForStaff && role !== "admin"
          ? `Shift cash count submitted (${saved.id}). Admin will review reconciliation in Accounting.`
          : `Shift cash drawer closed (${saved.id}) · Variance: ${difference >= 0 ? "+" : "-"}${formatCurrency(Math.abs(difference))}.`,
      );
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : "Could not save shift cash reconciliation.",
      );
    } finally {
      setShiftCloseSaving(false);
    }
  }

  async function handleShareReceipt(tx: PosTransaction) {
    const text = formatPosReceiptText(tx, settings);
    try {
      if (navigator.share) {
        await navigator.share({
          title: `${settings.restaurantName} Receipt ${tx.receiptNumber}`,
          text,
        });
        setShareFeedback("Shared receipt cleanly.");
        return;
      }
      await navigator.clipboard.writeText(text);
      setShareFeedback("Copied receipt text to clipboard.");
    } catch {
      setShareFeedback("Download the receipt file to share.");
    }
  }

  return (
    <div className="spos-shell">
      {/* TOP BAR */}
      <header className="spos-topbar">
        <div className="spos-title-group">
          <h1>{settings.restaurantName} • Counter &amp; Table Terminal</h1>
          <p>
            Custom table billing, kitchen batches, waiting lounge &amp; shift
            totals — <strong>{reportData.dayBills.length}</strong> bills today ·{" "}
            <strong>{formatCurrency(reportData.totalSales)}</strong>
          </p>
        </div>

        <div className="spos-top-tabs">
          <button
            type="button"
            className={`spos-top-tab ${activeTab === "terminal" ? "active" : ""}`}
            onClick={() => setActiveTab("terminal")}
          >
            <Utensils size={15} />
            Counter Terminal
          </button>

          <button
            type="button"
            className={`spos-top-tab ${activeTab === "bills" ? "active" : ""}`}
            onClick={() => setActiveTab("bills")}
          >
            <ReceiptText size={15} />
            Order &amp; Receipt Log ({unifiedBills.length})
          </button>

          <button
            type="button"
            className={`spos-top-tab ${activeTab === "reports" ? "active" : ""}`}
            onClick={() => setActiveTab("reports")}
          >
            <BarChart3 size={15} />
            Shift Summary
          </button>

          <Link
            to={role === "admin" ? "/admin/inventory" : "/staff/items"}
            className="spos-top-tab"
            style={{ textDecoration: "none" }}
          >
            <Package size={15} />
            Manage Items
          </Link>

          <Link
            to="/staff/reversals"
            className="spos-top-tab"
            style={{ textDecoration: "none" }}
          >
            <RotateCcw size={15} />
            Returns / Reversal
          </Link>
        </div>
      </header>

      {linkedReservation && (
        <div className="spos-reservation-banner">
          <div>
            <strong>
              Reservation Linked: #{linkedReservation.id}
            </strong>{" "}
            · {linkedReservation.customerName} (Party {linkedReservation.partySize}) ·
            Allotted{" "}
            <strong>
              {selectedTable
                ? `Table ${selectedTable.number}`
                : linkedReservation.tableId}
            </strong>
          </div>
          {reservationCreditAvailable > 0 && (
            <strong>
              Advance Credit Available:{" "}
              {formatCurrency(reservationCreditAvailable)} (Applied:{" "}
              {formatCurrency(reservationCreditApplied)})
            </strong>
          )}
        </div>
      )}

      {statusNotice && (
        <div className="spos-banner-notice" role="status">
          <span>{statusNotice}</span>
          <button
            type="button"
            style={{
              border: "none",
              background: "transparent",
              cursor: "pointer",
              color: "inherit",
            }}
            onClick={() => setStatusNotice("")}
          >
            <X size={16} />
          </button>
        </div>
      )}

      {errorMessage && (
        <div className="spos-banner-error" role="alert">
          {errorMessage}
        </div>
      )}

      {/* TAB 1: POS TERMINAL */}
      {activeTab === "terminal" && (
        <>
          {/* ACTION STRIP */}
          <div className="spos-action-strip">
            <div className="spos-action-left">
              {!linkedReservation && (
                <button
                  type="button"
                  className={`spos-chip-btn ${showTablesGrid ? "is-active" : ""}`}
                  onClick={() => setShowTablesGrid((prev) => !prev)}
                >
                  <Grid size={15} />
                  {showTablesGrid
                    ? "Hide Tables & Held Grid"
                    : `Tables / Rooms / Held (${
                        heldBills.length +
                        activePickupOrders.length +
                        activeRoomOrders.length
                      })`}
                </button>
              )}

              {selectedTable && effectiveServiceMode === "dine-in" && (
                <span
                  style={{
                    padding: "6px 12px",
                    borderRadius: "9px",
                    background: activeTableOrder ? "#dbeafe" : "#dcfce7",
                    color: activeTableOrder ? "#1e40af" : "#166534",
                    fontSize: "0.82rem",
                    fontWeight: 800,
                  }}
                >
                  Table {selectedTable.number}
                  {activeTableOrder
                    ? ` • Running Order (${formatCurrency(getOrderCombinedTotal(activeTableOrder))})`
                    : " • Ready for New KOT"}
                </span>
              )}

              {activeRoomOrder && effectiveServiceMode === "room-service" && (
                <span
                  style={{
                    padding: "6px 12px",
                    borderRadius: "9px",
                    background: "#eef2ff",
                    color: "#3730a3",
                    fontSize: "0.82rem",
                    fontWeight: 800,
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "6px",
                  }}
                >
                  {activeRoomOrder.roomServiceName || `Room #${activeRoomOrder.id}`} •{" "}
                  {formatCurrency(getOrderCombinedTotal(activeRoomOrder))}
                  <button
                    type="button"
                    style={{
                      border: "none",
                      background: "transparent",
                      color: "inherit",
                      cursor: "pointer",
                      padding: 0,
                      display: "grid",
                    }}
                    title="Clear Room Selection"
                    onClick={() => setSelectedRoomOrderId("")}
                  >
                    <X size={14} />
                  </button>
                </span>
              )}

              {activePickupOrder && effectiveServiceMode === "pickup" && (
                <span
                  style={{
                    padding: "6px 12px",
                    borderRadius: "9px",
                    background: "#dbeafe",
                    color: "#1e40af",
                    fontSize: "0.82rem",
                    fontWeight: 800,
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "6px",
                  }}
                >
                  Pick Up #{activePickupOrder.id.slice(-6)} •{" "}
                  {formatCurrency(getOrderCombinedTotal(activePickupOrder))}
                  <button
                    type="button"
                    style={{
                      border: "none",
                      background: "transparent",
                      color: "inherit",
                      cursor: "pointer",
                      padding: 0,
                      display: "grid",
                    }}
                    title="Switch to New Pick Up"
                    onClick={() => setSelectedPickupOrderId("")}
                  >
                    <X size={14} />
                  </button>
                </span>
              )}
            </div>

            <div className="spos-action-right">
              <button
                type="button"
                className="spos-chip-btn"
                onClick={() => {
                  setScanCodeInput("");
                  setCameraScanStatus("");
                  setScanModalOpen(true);
                }}
              >
                <Barcode size={15} />
                Scan Barcode
              </button>
              <button
                type="button"
                className={`spos-chip-btn ${showCustomerInputs ? "is-dark" : ""}`}
                onClick={() => setShowCustomerInputs((prev) => !prev)}
              >
                <UserPlus size={15} />
                {showCustomerInputs ? "Hide Customer" : "Add Customer"}
              </button>
            </div>
          </div>

          {/* INTERACTIVE COLOR-CODED TABLES, PICKUP & HELD BILLS FLOOR GRID */}
          {showTablesGrid && !linkedReservation && (
            <section className="spos-tables-panel" aria-label="Floor Tables & Held Bills">
              <div className="spos-tables-filters">
                {(
                  [
                    [
                      "all",
                      `All (${
                        enabledTables.length +
                        activePickupOrders.length +
                        activeRoomOrders.length +
                        heldBills.length
                      })`,
                    ],
                    [
                      "occupied",
                      `Running (${
                        Array.from(activeOrderByTableId.values()).length +
                        activePickupOrders.length +
                        activeRoomOrders.length
                      })`,
                    ],
                    ["dine-in", `Dine-In (${enabledTables.length})`],
                    ["pickup", `Pick Up (${activePickupOrders.length})`],
                    ["room-service", `Room Service (${activeRoomOrders.length})`],
                    ["held", `Held Bills (${heldBills.length})`],
                    ["available", "Available"],
                    ["reserved", "Reserved"],
                    ["cleaning", "Cleaning"],
                  ] as const
                ).map(([filterKey, label]) => (
                  <button
                    key={filterKey}
                    type="button"
                    className={`spos-chip-btn ${
                      tableFilter === filterKey ? "is-active" : ""
                    }`}
                    onClick={() => setTableFilter(filterKey)}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <div className="spos-floor-grid">
                {filteredTables.map((table) => {
                  const runningOrder = activeOrderByTableId.get(table.id);
                  const displayStatus = runningOrder
                    ? "occupied"
                    : table.status;

                  return (
                    <button
                      key={table.id}
                      type="button"
                      className={`spos-table-card status-${displayStatus}${
                        effectiveTableId === table.id ? " is-selected" : ""
                      }`}
                      onClick={() => selectTableFromFloor(table.id)}
                    >
                      <div className="spos-table-card-head">
                        <strong>Table {table.number}</strong>
                        <span className="spos-table-pill">
                          {runningOrder ? "Running" : table.status}
                        </span>
                      </div>

                      <div className="spos-table-card-body">
                        {runningOrder ? (
                          <>
                            <span>#{runningOrder.id.slice(-8)}</span>
                            <strong style={{ fontSize: "0.95rem" }}>
                              {formatCurrency(
                                getOrderCombinedTotal(runningOrder),
                              )}
                            </strong>
                          </>
                        ) : (
                          <span>{table.capacity} seats • Tap to bill</span>
                        )}
                      </div>
                    </button>
                  );
                })}

                {filteredPickupTiles.map((pickupOrder) => (
                  <button
                    key={pickupOrder.id}
                    type="button"
                    className={`spos-table-card status-reserved${
                      selectedPickupOrderId === pickupOrder.id ? " is-selected" : ""
                    }`}
                    onClick={() => selectPickupFromFloor(pickupOrder.id)}
                  >
                    <div className="spos-table-card-head">
                      <strong>Pick Up #{pickupOrder.id.slice(-6)}</strong>
                      <span className="spos-table-pill">
                        {pickupOrder.status}
                      </span>
                    </div>

                    <div className="spos-table-card-body">
                      <span>{pickupOrder.customer.name || "Pick Up Guest"}</span>
                      <strong style={{ fontSize: "0.95rem" }}>
                        {formatCurrency(getOrderCombinedTotal(pickupOrder))}
                      </strong>
                    </div>
                  </button>
                ))}

                {filteredRoomTiles.map((roomOrder) => (
                  <button
                    key={roomOrder.id}
                    type="button"
                    className={`spos-table-card status-occupied${
                      selectedRoomOrderId === roomOrder.id ? " is-selected" : ""
                    }`}
                    style={{
                      borderColor:
                        selectedRoomOrderId === roomOrder.id
                          ? "#4338ca"
                          : "#818cf8",
                      background: "#eef2ff",
                    }}
                    onClick={() => selectRoomFromFloor(roomOrder.id)}
                  >
                    <div className="spos-table-card-head">
                      <strong>
                        {roomOrder.roomServiceName || `Room #${roomOrder.id.slice(-6)}`}
                      </strong>
                      <span className="spos-table-pill">
                        {roomOrder.roomCallVerified ? roomOrder.status : "Verify Call"}
                      </span>
                    </div>

                    <div className="spos-table-card-body">
                      <span>
                        #{roomOrder.id} · {roomOrder.customer.name || "Room Guest"}
                      </span>
                      <strong style={{ fontSize: "0.95rem" }}>
                        {formatCurrency(getOrderCombinedTotal(roomOrder))}
                      </strong>
                    </div>
                  </button>
                ))}

                {filteredHeldTiles.map((held) => (
                  <div
                    key={held.id}
                    role="button"
                    tabIndex={0}
                    className="spos-table-card status-occupied"
                    onClick={() => handleResumeHeldBill(held)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        handleResumeHeldBill(held);
                      }
                    }}
                  >
                    <div className="spos-table-card-head">
                      <strong>Hold {held.label}</strong>
                      <div style={{ display: "flex", alignItems: "center", gap: "4px" }}>
                        <span className="spos-table-pill">Held</span>
                        <button
                          type="button"
                          className="spos-mini-icon-btn"
                          title="Discard held bill"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleDeleteHeldBill(held.id);
                          }}
                        >
                          <Trash2 size={12} color="#dc2626" />
                        </button>
                      </div>
                    </div>

                    <div className="spos-table-card-body">
                      <span>
                        {held.customerName || held.serviceMode} •{" "}
                        {held.items.reduce((s, l) => s + l.quantity, 0)} items
                      </span>
                      <strong style={{ fontSize: "0.95rem" }}>
                        {formatCurrency(held.totalAmount)}
                      </strong>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* 3-COLUMN MASTER POS LAYOUT */}
          <div className="spos-terminal-grid">
            {/* LEFT CATEGORY RAIL */}
            <aside className="spos-cat-rail" aria-label="Categories">
              <button
                type="button"
                className={`spos-cat-btn is-all ${
                  selectedCategory === "all" ? "active" : ""
                }`}
                onClick={() => setSelectedCategory("all")}
              >
                All Items ({menuItems.length})
              </button>

              {categories.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  className={`spos-cat-btn ${
                    selectedCategory === cat ? "active" : ""
                  }`}
                  onClick={() => setSelectedCategory(cat)}
                >
                  {formatCategoryName(cat, settings.customCategories)}
                </button>
              ))}
            </aside>

            {/* CENTER SEARCH + PRODUCT TILES */}
            <section className="spos-center-panel">
              <div className="spos-search-wrap">
                <div style={{ display: "flex", gap: "8px", alignItems: "center" }}>
                  <div className="spos-search-box" style={{ flex: 1 }}>
                    <Search size={17} color="#64748b" />
                    <input
                      type="search"
                      placeholder="Search by Name, Barcode, or Item Code (press Enter to scan/add)..."
                      value={searchQuery}
                      onFocus={() => setSearchFocused(true)}
                      onBlur={() =>
                        window.setTimeout(() => setSearchFocused(false), 160)
                      }
                      onChange={(e) => setSearchQuery(e.target.value)}
                      onKeyDown={handleSearchKeyDown}
                    />
                  </div>
                  <button
                    type="button"
                    className="spos-chip-btn"
                    title="Open Camera / Barcode Scanner"
                    onClick={() => {
                      setScanCodeInput("");
                      setCameraScanStatus("");
                      setScanModalOpen(true);
                    }}
                  >
                    <Camera size={16} />
                  </button>
                </div>

                {autocompleteMatches.length > 0 && (
                  <div className="spos-autocomplete-menu">
                    {autocompleteMatches.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        className="spos-autocomplete-item"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => {
                          addTileToCart(item);
                          setSearchQuery("");
                          setSearchFocused(false);
                        }}
                      >
                        <span>
                          <strong>{item.name}</strong>
                          {(item.shortCode || item.barcode) && (
                            <small style={{ color: "#0f766e", marginLeft: "6px" }}>
                              [{item.shortCode || item.barcode}]
                            </small>
                          )}{" "}
                          ·{" "}
                          <small style={{ color: "#64748b" }}>
                            {formatCategoryName(
                              item.category,
                              settings.customCategories,
                            )}
                          </small>
                        </span>
                        <strong style={{ color: "#0f766e" }}>
                          {formatCurrency(item.price)}
                        </strong>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="spos-product-grid">
                {filteredProducts.map((item) => {
                  const inv = getInventoryForItem(item.id);
                  const tracked = Boolean(inv?.trackInventory);
                  const stockQty = tracked
                    ? Math.max(0, inv?.stockQuantity ?? 0)
                    : null;
                  const catDisabled = (settings.disabledCategories ?? []).some(
                    (c) => c.trim().toLowerCase() === item.category.trim().toLowerCase(),
                  );
                  const disabled =
                    catDisabled ||
                    !item.isAvailable ||
                    (stockQty !== null && stockQty <= 0);

                  return (
                    <button
                      key={item.id}
                      type="button"
                      className="spos-tile"
                      disabled={disabled}
                      onClick={() => addTileToCart(item)}
                    >
                      <div className="spos-tile-head">
                        <span className="spos-tile-name">
                          {item.name}
                          {(item.shortCode || item.barcode) && (
                            <small
                              style={{
                                display: "block",
                                fontSize: "0.7rem",
                                color: "#64748b",
                                fontWeight: 600,
                              }}
                            >
                              {item.shortCode || item.barcode}
                            </small>
                          )}
                        </span>
                        {item.foodType && (
                          <span
                            className={`spos-veg-dot${
                              item.foodType === "non-veg" ? " is-nonveg" : ""
                            }`}
                            title={item.foodType}
                          />
                        )}
                      </div>

                      <div className="spos-tile-foot">
                        <span className="spos-tile-price">
                          {formatCurrency(item.price)}
                        </span>
                        <span className="spos-tile-stock">
                          {!item.isAvailable
                            ? "Paused"
                            : tracked && stockQty !== null
                              ? `${stockQty} left`
                              : "+ Add"}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>

            {/* RIGHT ORDER / RUNNING KOT / BILLING DOCK */}
            <aside className="spos-dock">
              <div className="spos-service-tabs">
                {(Boolean(linkedReservation) || settings.dineInEnabled !== false) && (
                  <button
                    type="button"
                    className={`spos-service-tab ${
                      effectiveServiceMode === "dine-in" ? "active" : ""
                    }`}
                    onClick={() => {
                      setServiceMode("dine-in");
                      if (!effectiveTableId) {
                        setShowTablesGrid(true);
                      }
                    }}
                  >
                    Dine-In
                  </button>
                )}
                {!linkedReservation && settings.takeawayEnabled !== false && (
                  <button
                    type="button"
                    className={`spos-service-tab ${
                      effectiveServiceMode === "pickup" ? "active" : ""
                    }`}
                    onClick={() => setServiceMode("pickup")}
                  >
                    Pick Up
                  </button>
                )}
                {!linkedReservation && settings.waitingLoungeEnabled !== false && (
                  <button
                    type="button"
                    className={`spos-service-tab ${
                      effectiveServiceMode === "waiting-lounge" ? "active" : ""
                    }`}
                    onClick={() => setServiceMode("waiting-lounge")}
                  >
                    Wait Lounge
                  </button>
                )}
                {!linkedReservation && (
                  <button
                    type="button"
                    className={`spos-service-tab ${
                      effectiveServiceMode === "room-service" ? "active" : ""
                    }`}
                    onClick={() => {
                      setServiceMode("room-service");
                      if (!selectedRoomOrderId) {
                        setTableFilter("room-service");
                        setShowTablesGrid(true);
                      }
                    }}
                  >
                    Room ({activeRoomOrders.length})
                  </button>
                )}
                {!linkedReservation && (
                  <button
                    type="button"
                    className={`spos-service-tab ${
                      effectiveServiceMode === "quick-bill" ? "active" : ""
                    }`}
                    onClick={() => setServiceMode("quick-bill")}
                  >
                    Quick Bill
                  </button>
                )}
              </div>

              <div className="spos-kot-banner">
                <span>
                  {effectiveServiceMode === "dine-in"
                    ? selectedTable
                      ? `Table ${selectedTable.number}`
                      : "No Table Selected"
                    : effectiveServiceMode === "waiting-lounge"
                      ? `Waiting Lounge (${partySize} guests)`
                      : effectiveServiceMode === "room-service"
                        ? activeRoomOrder
                          ? activeRoomOrder.roomServiceName || `Room #${activeRoomOrder.id}`
                          : "Select Room Order"
                        : effectiveServiceMode === "pickup"
                          ? activePickupOrder
                            ? `Pick Up #${activePickupOrder.id.slice(-6)}`
                            : "Pick Up Order"
                          : "Counter Quick Bill"}
                </span>
                <span>
                  {activeRunningOrder
                    ? `Order #${activeRunningOrder.id.slice(-6)}`
                    : `New (${cartLines.reduce((s, l) => s + l.quantity, 0)} items)`}
                </span>
              </div>

              {effectiveServiceMode === "waiting-lounge" && (
                <label style={{ fontSize: "0.8rem", fontWeight: 700, color: "#334155" }}>
                  Waiting Lounge Party Size (1–20):
                  <input
                    type="number"
                    min={1}
                    max={20}
                    className="spos-input"
                    style={{ marginTop: "4px" }}
                    value={partySize}
                    onChange={(e) =>
                      setPartySize(Math.max(1, Math.min(20, Number(e.target.value) || 1)))
                    }
                  />
                </label>
              )}

              {/* RUNNING TABLE / PICKUP ORDER SUMMARY WHEN ACTIVE */}
              {activeRunningOrder && (
                <div className="spos-running-box">
                  <div className="spos-running-head">
                    <span>
                      {activeRunningOrder.type === "dine-in"
                        ? `Running Table Bill (${activeRunningOrder.status.toUpperCase()})`
                        : activeRunningOrder.type === "room-service"
                          ? `Room Service (${activeRunningOrder.roomCallVerified ? activeRunningOrder.status.toUpperCase() : "CALL VERIFY"})`
                          : `Running Pick Up (${activeRunningOrder.status.toUpperCase()})`}
                    </span>
                    <strong>
                      {formatCurrency(getOrderCombinedTotal(activeRunningOrder))}
                    </strong>
                  </div>

                  <div className="spos-running-items">
                    {activeRunningOrder.items.map((it, idx) => {
                      if (
                        it.itemStatus === "unavailable" ||
                        it.itemStatus === "cancelled"
                      ) {
                        return null;
                      }
                      const rowKey = `orig-${idx}`;
                      const isEditingRun = editingRunningKey === rowKey;
                      return (
                        <div key={rowKey}>
                          <div className="spos-running-row-grid">
                            <button
                              type="button"
                              className="spos-mini-icon-btn"
                              title="Remove item from running order"
                              disabled={isBusy}
                              onClick={() =>
                                void handleRemoveRunningItem({
                                  orderId: activeRunningOrder.id,
                                  targetType: "original",
                                  itemIndex: idx,
                                  itemName: it.name,
                                })
                              }
                            >
                              <Trash2 size={11} color="#dc2626" />
                            </button>

                            <div style={{ minWidth: 0 }}>
                              <span style={{ fontWeight: 700, display: "block" }}>
                                {it.name} × {it.quantity}
                              </span>
                              <small style={{ color: "#64748b", fontSize: "0.72rem" }}>
                                {formatCurrency(it.unitPrice)} ea
                                {it.specialInstructions
                                  ? ` · ${it.specialInstructions}`
                                  : ""}
                              </small>
                            </div>

                            <button
                              type="button"
                              className="spos-mini-icon-btn"
                              title="Edit quantity, price or note"
                              disabled={isBusy}
                              onClick={() =>
                                openRunningItemEditor(
                                  rowKey,
                                  it.quantity,
                                  it.unitPrice,
                                  it.specialInstructions,
                                )
                              }
                            >
                              <Pencil size={11} />
                            </button>

                            <strong style={{ textAlign: "right", fontSize: "0.8rem" }}>
                              {formatCurrency(it.unitPrice * it.quantity)}
                            </strong>
                          </div>

                          {isEditingRun && (
                            <div className="spos-cart-editor">
                              <div className="spos-cart-editor-row">
                                <label>
                                  <span>Qty</span>
                                  <input
                                    type="number"
                                    min={0}
                                    step={1}
                                    className="spos-input"
                                    value={runningEditQty}
                                    onChange={(e) => setRunningEditQty(e.target.value)}
                                  />
                                </label>
                                <label>
                                  <span>Price (₹)</span>
                                  <input
                                    type="number"
                                    min={0}
                                    step="0.01"
                                    className="spos-input"
                                    value={runningEditPrice}
                                    onChange={(e) => setRunningEditPrice(e.target.value)}
                                  />
                                </label>
                              </div>
                              <input
                                type="text"
                                className="spos-input"
                                placeholder="Reason / note (optional)"
                                value={runningEditNote}
                                onChange={(e) => setRunningEditNote(e.target.value)}
                              />
                              <div className="spos-cart-editor-actions">
                                <button
                                  type="button"
                                  className="spos-btn-secondary"
                                  style={{ padding: "5px 9px", fontSize: "0.74rem" }}
                                  onClick={() => setEditingRunningKey(null)}
                                >
                                  Cancel
                                </button>
                                <button
                                  type="button"
                                  className="spos-btn-primary is-green"
                                  style={{ padding: "5px 11px", fontSize: "0.74rem" }}
                                  disabled={isBusy}
                                  onClick={() =>
                                    void handleSaveRunningItem({
                                      orderId: activeRunningOrder.id,
                                      targetType: "original",
                                      itemIndex: idx,
                                    })
                                  }
                                >
                                  Save
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}

                    {(activeRunningOrder.additionalBatches ?? [])
                      .filter((b) => b.status !== "cancelled")
                      .flatMap((b, bIdx) =>
                        b.items.map((it, iIdx) => {
                          if (
                            it.itemStatus === "unavailable" ||
                            it.itemStatus === "cancelled"
                          ) {
                            return null;
                          }
                          const rowKey = `b-${b.id}-${iIdx}`;
                          const isEditingRun = editingRunningKey === rowKey;
                          return (
                            <div key={rowKey}>
                              <div className="spos-running-row-grid">
                                <button
                                  type="button"
                                  className="spos-mini-icon-btn"
                                  title="Remove item from KOT batch"
                                  disabled={isBusy}
                                  onClick={() =>
                                    void handleRemoveRunningItem({
                                      orderId: activeRunningOrder.id,
                                      targetType: "batch",
                                      batchId: b.id,
                                      itemIndex: iIdx,
                                      itemName: it.name,
                                    })
                                  }
                                >
                                  <Trash2 size={11} color="#dc2626" />
                                </button>

                                <div style={{ minWidth: 0 }}>
                                  <span style={{ fontWeight: 700, display: "block" }}>
                                    {it.name} × {it.quantity}{" "}
                                    <small style={{ color: "#0f766e" }}>
                                      (KOT +{bIdx + 1})
                                    </small>
                                  </span>
                                  <small style={{ color: "#64748b", fontSize: "0.72rem" }}>
                                    {formatCurrency(it.unitPrice)} ea
                                    {it.specialInstructions
                                      ? ` · ${it.specialInstructions}`
                                      : ""}
                                  </small>
                                </div>

                                <button
                                  type="button"
                                  className="spos-mini-icon-btn"
                                  title="Edit quantity, price or note"
                                  disabled={isBusy}
                                  onClick={() =>
                                    openRunningItemEditor(
                                      rowKey,
                                      it.quantity,
                                      it.unitPrice,
                                      it.specialInstructions,
                                    )
                                  }
                                >
                                  <Pencil size={11} />
                                </button>

                                <strong style={{ textAlign: "right", fontSize: "0.8rem" }}>
                                  {formatCurrency(it.unitPrice * it.quantity)}
                                </strong>
                              </div>

                              {isEditingRun && (
                                <div className="spos-cart-editor">
                                  <div className="spos-cart-editor-row">
                                    <label>
                                      <span>Qty</span>
                                      <input
                                        type="number"
                                        min={0}
                                        step={1}
                                        className="spos-input"
                                        value={runningEditQty}
                                        onChange={(e) => setRunningEditQty(e.target.value)}
                                      />
                                    </label>
                                    <label>
                                      <span>Price (₹)</span>
                                      <input
                                        type="number"
                                        min={0}
                                        step="0.01"
                                        className="spos-input"
                                        value={runningEditPrice}
                                        onChange={(e) => setRunningEditPrice(e.target.value)}
                                      />
                                    </label>
                                  </div>
                                  <input
                                    type="text"
                                    className="spos-input"
                                    placeholder="Reason / note (optional)"
                                    value={runningEditNote}
                                    onChange={(e) => setRunningEditNote(e.target.value)}
                                  />
                                  <div className="spos-cart-editor-actions">
                                    <button
                                      type="button"
                                      className="spos-btn-secondary"
                                      style={{ padding: "5px 9px", fontSize: "0.74rem" }}
                                      onClick={() => setEditingRunningKey(null)}
                                    >
                                      Cancel
                                    </button>
                                    <button
                                      type="button"
                                      className="spos-btn-primary is-green"
                                      style={{ padding: "5px 11px", fontSize: "0.74rem" }}
                                      disabled={isBusy}
                                      onClick={() =>
                                        void handleSaveRunningItem({
                                          orderId: activeRunningOrder.id,
                                          targetType: "batch",
                                          batchId: b.id,
                                          itemIndex: iIdx,
                                        })
                                      }
                                    >
                                      Save
                                    </button>
                                  </div>
                                </div>
                              )}
                            </div>
                          );
                        }),
                      )}
                  </div>

                  <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "center" }}>
                    <button
                      type="button"
                      className="spos-btn-secondary"
                      style={{ flex: "1 1 130px" }}
                      onClick={() => openOrderSlipModal(activeRunningOrder, "kot")}
                      disabled={isBusy}
                      title="Print Kitchen KOT (Item & Quantity only, no amount)"
                    >
                      <ChefHat size={15} />
                      Kitchen KOT
                    </button>

                    <button
                      type="button"
                      style={{ flex: "1 1 180px" }}
                      className={
                        cartLines.length > 0
                          ? "spos-btn-secondary"
                          : "spos-btn-primary is-emerald"
                      }
                      onClick={() => openPaymentModal(activeRunningOrder, false)}
                      disabled={isBusy}
                    >
                      <CheckCircle2 size={15} />
                      {getOrderPendingDueTotal(activeRunningOrder) === 0
                        ? activeRunningOrder.type === "dine-in"
                          ? "Release Table (Already Paid)"
                          : "Complete Order (Already Paid)"
                        : cartLines.length > 0
                          ? `Settle Order Only (${formatCurrency(
                              getOrderPendingDueTotal(activeRunningOrder),
                            )})`
                          : activeRunningOrder.type === "dine-in"
                            ? `Settle & Release Table (${formatCurrency(
                                getOrderPendingDueTotal(activeRunningOrder),
                              )})`
                            : `Settle & Complete (${formatCurrency(
                                getOrderPendingDueTotal(activeRunningOrder),
                              )})`}
                    </button>
                  </div>
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: "5px",
                      fontSize: "0.72rem",
                      color: "#64748b",
                      fontWeight: 600,
                    }}
                  >
                    <Lock size={12} />
                    Billed item edits/removals log Staff Name &amp; Reason for accounting
                  </div>
                </div>
              )}

              {/* OPTIONAL CUSTOMER FIELDS */}
              {(showCustomerInputs || customerName || customerPhone) && (
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "1fr 1fr",
                    gap: "6px",
                  }}
                >
                  <input
                    type="text"
                    className="spos-input"
                    placeholder="Customer Name"
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                  />
                  <input
                    type="tel"
                    className="spos-input"
                    placeholder="Mobile Number"
                    value={customerPhone}
                    onChange={(e) => setCustomerPhone(e.target.value)}
                  />
                </div>
              )}

              {/* NEW CART / KOT ITEMS LIST (Delete | Item Name | Edit | Amount) */}
              <div className="spos-cart-items">
                {cartLines.length > 0 && (
                  <div className="spos-cart-header">
                    <span>Del</span>
                    <span>Item Name</span>
                    <span>Edit</span>
                    <span>Amount</span>
                  </div>
                )}

                {cartLines.length === 0 ? (
                  <p
                    style={{
                      margin: "14px 4px",
                      fontSize: "0.82rem",
                      color: "#64748b",
                      textAlign: "center",
                    }}
                  >
                    {activeRunningOrder
                      ? "Tap items to add another KOT batch, or edit/settle the running order above."
                      : "Tap or scan menu items to build this bill."}
                  </p>
                ) : (
                  cartLines.map((line) => {
                    const catalogItem = getItemById(line.menuItemId);
                    const catalogPrice = catalogItem
                      ? Number(catalogItem.price)
                      : line.unitPrice;
                    const isPriceChanged =
                      Math.abs(line.unitPrice - catalogPrice) > 0.005;
                    const isEditing = editingLineId === line.lineId;

                    return (
                      <div key={line.lineId} className="spos-cart-row-wrap">
                        <div className="spos-cart-row">
                          <button
                            type="button"
                            className="spos-mini-icon-btn"
                            title="Delete item"
                            onClick={() => updateLineQty(line.lineId, 0)}
                          >
                            <Trash2 size={12} color="#dc2626" />
                          </button>

                          <div style={{ minWidth: 0 }}>
                            <strong style={{ display: "block" }}>{line.name}</strong>
                            <div
                              style={{
                                display: "flex",
                                alignItems: "center",
                                gap: "6px",
                                flexWrap: "wrap",
                                marginTop: "2px",
                              }}
                            >
                              <small style={{ color: "#64748b" }}>
                                {formatCurrency(line.unitPrice)}
                                {isPriceChanged && (
                                  <span style={{ color: "#0f766e", marginLeft: "4px" }}>
                                    (Std {formatCurrency(catalogPrice)})
                                  </span>
                                )}
                              </small>
                              <div className="spos-qty-ctrl">
                                <button
                                  type="button"
                                  className="spos-mini-icon-btn"
                                  onClick={() =>
                                    updateLineQty(line.lineId, line.quantity - 1)
                                  }
                                >
                                  <Minus size={10} />
                                </button>
                                <strong style={{ minWidth: "16px", textAlign: "center" }}>
                                  {line.quantity}
                                </strong>
                                <button
                                  type="button"
                                  className="spos-mini-icon-btn"
                                  onClick={() =>
                                    updateLineQty(line.lineId, line.quantity + 1)
                                  }
                                >
                                  <Plus size={10} />
                                </button>
                              </div>
                            </div>
                            {line.note && (
                              <div className="spos-cart-note-tag">
                                Reason / Note: {line.note}
                              </div>
                            )}
                          </div>

                          <button
                            type="button"
                            className="spos-mini-icon-btn"
                            title="Edit item price or add reason"
                            onClick={() => openLineEditor(line)}
                          >
                            <Pencil size={12} />
                          </button>

                          <span className="spos-cart-amount">
                            {formatCurrency(line.unitPrice * line.quantity)}
                          </span>
                        </div>

                        {isEditing && (
                          <div className="spos-cart-editor">
                            <div className="spos-cart-editor-row">
                              <label>
                                <span>Price (₹)</span>
                                <input
                                  type="number"
                                  min={0}
                                  step="0.01"
                                  className="spos-input"
                                  value={editPriceInput}
                                  onChange={(e) => setEditPriceInput(e.target.value)}
                                />
                              </label>
                              {catalogItem && (
                                <button
                                  type="button"
                                  className="spos-chip-btn"
                                  style={{ padding: "7px 10px", fontSize: "0.75rem" }}
                                  onClick={() =>
                                    setEditPriceInput(String(catalogItem.price))
                                  }
                                >
                                  Reset {formatCurrency(catalogItem.price)}
                                </button>
                              )}
                            </div>

                            <input
                              type="text"
                              className="spos-input"
                              placeholder="Reason for change / note (optional)"
                              value={editNoteInput}
                              onChange={(e) => setEditNoteInput(e.target.value)}
                            />

                            <div className="spos-cart-editor-actions">
                              <button
                                type="button"
                                className="spos-btn-secondary"
                                style={{ padding: "6px 10px", fontSize: "0.78rem" }}
                                onClick={() => setEditingLineId(null)}
                              >
                                Cancel
                              </button>
                              <button
                                type="button"
                                className="spos-btn-primary is-green"
                                style={{ padding: "6px 12px", fontSize: "0.78rem" }}
                                onClick={() => saveLineEditor(line.lineId)}
                              >
                                Save Item
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>

              {effectiveServiceMode === "quick-bill" && cartLines.length > 0 && (
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "1fr 1fr",
                    gap: "6px",
                  }}
                >
                  <select
                    className="spos-input"
                    value={discountType}
                    onChange={(e) =>
                      setDiscountType(e.target.value as PosDiscountType)
                    }
                  >
                    <option value="none">No Discount</option>
                    <option value="percentage">Discount %</option>
                    <option value="fixed">Flat ₹ Off</option>
                  </select>
                  {discountType !== "none" && (
                    <input
                      type="number"
                      min={0}
                      step="0.01"
                      className="spos-input"
                      placeholder={discountType === "percentage" ? "%" : "₹"}
                      value={discountInput}
                      onChange={(e) => setDiscountInput(e.target.value)}
                    />
                  )}
                </div>
              )}

              {effectiveServiceMode === "quick-bill" &&
                (settings.customOrderChannels ?? []).length > 0 && (
                  <div
                    style={{
                      display: "flex",
                      flexDirection: "column",
                      gap: "7px",
                      padding: "8px 10px",
                      borderRadius: "10px",
                      background: "#f8fafc",
                      border: "1px solid #e2e8f0",
                    }}
                  >
                    <span
                      style={{
                        fontSize: "0.74rem",
                        fontWeight: 800,
                        color: "#475569",
                        textTransform: "uppercase",
                        letterSpacing: "0.04em",
                      }}
                    >
                      Order Source / Platform
                    </span>
                    <div style={{ display: "flex", flexWrap: "wrap", gap: "6px" }}>
                      {["Direct Counter", ...(settings.customOrderChannels ?? [])].map(
                        (channelName) => {
                          const isSelected = salesChannel === channelName;
                          return (
                            <button
                              key={channelName}
                              type="button"
                              onClick={() => setSalesChannel(channelName)}
                              style={{
                                padding: "5px 10px",
                                borderRadius: "999px",
                                border: isSelected
                                  ? "1px solid #6b1028"
                                  : "1px solid #cbd5e1",
                                background: isSelected ? "#6b1028" : "#ffffff",
                                color: isSelected ? "#ffffff" : "#0f172a",
                                fontSize: "0.78rem",
                                fontWeight: 700,
                                cursor: "pointer",
                              }}
                            >
                              {channelName}
                            </button>
                          );
                        },
                      )}
                    </div>
                    {salesChannel !== "Direct Counter" && (
                      <input
                        type="text"
                        className="spos-input"
                        placeholder={`${salesChannel} Order Ref / ID (optional)`}
                        value={externalOrderRef}
                        onChange={(e) => setExternalOrderRef(e.target.value)}
                      />
                    )}
                  </div>
                )}

              <input
                type="text"
                className="spos-input"
                placeholder="KOT / Counter Note (optional)"
                value={orderNotes}
                onChange={(e) => setOrderNotes(e.target.value)}
              />

              <div className="spos-total-strip">
                <span>
                  {activeRunningOrder
                    ? cartLines.length > 0
                      ? `Combined Due (${
                          activeRunningOrder.type === "dine-in" ? "Table" : "Order"
                        } + ${cartLines.reduce(
                          (s, l) => s + l.quantity,
                          0,
                        )} Item${cartLines.reduce((s, l) => s + l.quantity, 0) > 1 ? "s" : ""})`
                      : `Counter Add-Ons (GST ${billTotals.gstRate}%)`
                    : reservationCreditApplied > 0
                      ? `Payable After Advance (GST ${billTotals.gstRate}%)`
                      : `Total (GST ${billTotals.gstRate}%)`}
                </span>
                <span>
                  {formatCurrency(
                    activeRunningOrder && cartLines.length > 0
                      ? Math.round(
                          (getOrderPendingDueTotal(activeRunningOrder) +
                            payableDraftTotal) *
                            100,
                        ) / 100
                      : payableDraftTotal,
                  )}
                </span>
              </div>

              <div
                className={
                  effectiveServiceMode !== "quick-bill" &&
                  !activeRunningOrder &&
                  (effectiveServiceMode === "waiting-lounge" ||
                    effectiveServiceMode === "dine-in")
                    ? "spos-dock-actions"
                    : "spos-dock-actions-three"
                }
              >
                <button
                  type="button"
                  className="spos-btn-secondary"
                  disabled={cartLines.length === 0 || isBusy}
                  onClick={handleHoldCurrentBill}
                  title="Hold current items and recall from top grid"
                >
                  <PauseCircle size={15} />
                  Hold
                </button>

                {effectiveServiceMode !== "quick-bill" ? (
                  (effectiveServiceMode === "dine-in" ||
                    effectiveServiceMode === "pickup" ||
                    effectiveServiceMode === "room-service") &&
                  activeRunningOrder ? (
                    <>
                      <button
                        type="button"
                        className="spos-btn-primary"
                        disabled={isBusy || cartLines.length === 0}
                        onClick={() => void handleSaveOrderOrKot()}
                      >
                        <ShoppingCart size={15} />
                        {effectiveServiceMode === "dine-in"
                          ? "Add to Table"
                          : effectiveServiceMode === "room-service"
                            ? "Add to Room Order"
                            : "Add Items"}
                      </button>

                      <button
                        type="button"
                        className="spos-btn-primary is-emerald"
                        disabled={isBusy}
                        onClick={() =>
                          openPaymentModal(
                            activeRunningOrder,
                            cartLines.length > 0,
                          )
                        }
                      >
                        <CheckCircle2 size={15} />
                        {cartLines.length > 0
                          ? `Settle (${formatCurrency(
                              Math.round(
                                (getOrderPendingDueTotal(activeRunningOrder) +
                                  payableDraftTotal) *
                                  100,
                              ) / 100,
                            )})`
                          : getOrderPendingDueTotal(activeRunningOrder) === 0
                            ? "Release"
                            : `Settle (${formatCurrency(
                                getOrderPendingDueTotal(activeRunningOrder),
                              )})`}
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        type="button"
                        className="spos-btn-primary is-green"
                        disabled={isBusy || cartLines.length === 0}
                        onClick={() => void handleSaveOrderOrKot()}
                      >
                        <ShoppingCart size={15} />
                        {effectiveServiceMode === "waiting-lounge"
                          ? "Add Queue"
                          : "Save KOT"}
                      </button>

                      {effectiveServiceMode !== "waiting-lounge" &&
                        effectiveServiceMode !== "dine-in" && (
                          <button
                            type="button"
                            className="spos-btn-primary"
                            disabled={isBusy || cartLines.length === 0}
                            onClick={() => openPaymentModal(null, false)}
                          >
                            <CheckCircle2 size={15} />
                            Payment
                          </button>
                        )}
                    </>
                  )
                ) : (
                  <>
                    <button
                      type="button"
                      className="spos-btn-secondary"
                      disabled={cartLines.length === 0}
                      onClick={clearDraftCart}
                    >
                      Clear
                    </button>
                    <button
                      type="button"
                      className="spos-btn-primary is-green"
                      disabled={isBusy || cartLines.length === 0}
                      onClick={() => openPaymentModal(null)}
                    >
                      <CheckCircle2 size={15} />
                      Settle
                    </button>
                  </>
                )}
              </div>
            </aside>
          </div>
        </>
      )}

      {/* TAB 2: BILLS & RECEIPTS */}
      {activeTab === "bills" && (
        <section className="spos-bills-wrap">
          <div
            style={{
              display: "flex",
              flexWrap: "wrap",
              justifyContent: "space-between",
              gap: "10px",
              alignItems: "center",
            }}
          >
            <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
              <button
                type="button"
                className={`spos-chip-btn ${billsScope === "today" ? "is-active" : ""}`}
                onClick={() => setBillsScope("today")}
              >
                Today&apos;s Bills (
                {
                  unifiedBills.filter(
                    (b) => getLocalDateKey(b.createdAt) === todayKey,
                  ).length
                }
                )
              </button>
              <button
                type="button"
                className={`spos-chip-btn ${billsScope === "all" ? "is-active" : ""}`}
                onClick={() => setBillsScope("all")}
              >
                All Bills ({unifiedBills.length})
              </button>
            </div>

            <div className="spos-search-box" style={{ minWidth: "250px" }}>
              <Search size={16} color="#64748b" />
              <input
                type="search"
                placeholder="Search bill #, customer, or table..."
                value={billsSearch}
                onChange={(e) => setBillsSearch(e.target.value)}
              />
            </div>
          </div>

          <div className="spos-table-scroll">
            <table className="spos-data-table">
              <thead>
                <tr>
                  <th>Sr</th>
                  <th>Bill / Order No</th>
                  <th>Table / Mode</th>
                  <th>Type</th>
                  <th>Status</th>
                  <th>Payment</th>
                  <th>Customer</th>
                  <th>Amount</th>
                </tr>
              </thead>
              <tbody>
                {filteredBills.length === 0 ? (
                  <tr>
                    <td colSpan={8} style={{ textAlign: "center", color: "#64748b" }}>
                      No bills found for this filter.
                    </td>
                  </tr>
                ) : (
                  filteredBills.map((bill, idx) => (
                    <tr
                      key={bill.id}
                      className={selectedBill?.id === bill.id ? "is-selected" : ""}
                      onClick={() => setSelectedBillId(bill.id)}
                    >
                      <td>{idx + 1}</td>
                      <td>
                        <strong>{bill.id}</strong>
                      </td>
                      <td>{bill.tableOrMode}</td>
                      <td style={{ textTransform: "capitalize" }}>
                        {bill.orderType}
                      </td>
                      <td style={{ textTransform: "capitalize" }}>
                        {bill.status}
                      </td>
                      <td>{bill.paymentLabel}</td>
                      <td>{bill.customerName}</td>
                      <td>
                        <strong>{formatCurrency(bill.amount)}</strong>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {selectedBill && (
            <div
              style={{
                border: "1px solid #e2e8f0",
                borderRadius: "13px",
                padding: "14px",
                background: "#f8fafc",
                display: "flex",
                flexDirection: "column",
                gap: "10px",
              }}
            >
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  flexWrap: "wrap",
                  gap: "10px",
                  alignItems: "center",
                }}
              >
                <div>
                  <strong style={{ fontSize: "1rem" }}>
                    Bill #{selectedBill.id} · {selectedBill.tableOrMode}
                  </strong>
                  <div style={{ fontSize: "0.82rem", color: "#64748b" }}>
                    {new Date(selectedBill.createdAt).toLocaleString("en-IN")} ·{" "}
                    {selectedBill.customerName} · {selectedBill.paymentLabel}
                  </div>
                </div>

                <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                  {selectedBill.posTx && (
                    <button
                      type="button"
                      className="spos-chip-btn"
                      onClick={() => {
                        setActiveReceipt(selectedBill.posTx!);
                        setShareFeedback("");
                      }}
                    >
                      <FileText size={15} />
                      View / Print Receipt
                    </button>
                  )}

                  {selectedBill.order && (
                    <button
                      type="button"
                      className="spos-chip-btn"
                      onClick={() => openOrderSlipModal(selectedBill.order!, "kot")}
                    >
                      <ChefHat size={15} />
                      Kitchen KOT (No Amount)
                    </button>
                  )}

                  {selectedBill.order &&
                    (selectedBill.order.status === "completed" ||
                      selectedBill.order.paymentStatus === "paid") && (
                    <button
                      type="button"
                      className="spos-chip-btn"
                      onClick={() => openOrderSlipModal(selectedBill.order!, "bill")}
                    >
                      <FileText size={15} />
                      View / Print Bill Slip
                    </button>
                  )}

                  {selectedBill.order && (
                    <Link
                      to={`${role === "admin" ? "/admin/orders/" : "/staff/orders/"}${encodeURIComponent(selectedBill.order.id)}`}
                      className="spos-chip-btn"
                      style={{ textDecoration: "none" }}
                    >
                      <ExternalLink size={15} />
                      Open Order Details
                    </Link>
                  )}

                  <Link
                    to={`/staff/reversals?orderId=${encodeURIComponent(
                      selectedBill.id,
                    )}`}
                    className="spos-chip-btn"
                    style={{ textDecoration: "none" }}
                  >
                    <RotateCcw size={15} />
                    Return / Reverse Order
                  </Link>

                  {selectedBill.order &&
                    selectedBill.order.status !== "completed" &&
                    selectedBill.order.status !== "cancelled" && (
                      <button
                        type="button"
                        className="spos-btn-primary is-emerald"
                        onClick={() => openPaymentModal(selectedBill.order!)}
                      >
                        <CheckCircle2 size={15} />
                        Settle &amp; Complete Order
                      </button>
                    )}
                </div>
              </div>

              <div className="spos-table-scroll" style={{ background: "#ffffff" }}>
                <table className="spos-data-table">
                  <thead>
                    <tr>
                      <th>Item Name</th>
                      <th>Qty</th>
                      <th>Price</th>
                      <th>Amount</th>
                    </tr>
                  </thead>
                  <tbody>
                    {selectedBill.items.map((item, iIdx) => (
                      <tr key={`${selectedBill.id}-item-${iIdx}`}>
                        <td>{item.name}</td>
                        <td>{item.quantity}</td>
                        <td>{formatCurrency(item.unitPrice)}</td>
                        <td>
                          <strong>
                            {formatCurrency(item.unitPrice * item.quantity)}
                          </strong>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="spos-total-strip">
                <span>GRAND TOTAL</span>
                <span>{formatCurrency(selectedBill.amount)}</span>
              </div>
            </div>
          )}
        </section>
      )}

      {/* TAB 3: TODAY'S REPORTS */}
      {activeTab === "reports" && (
        <section className="spos-reports-wrap">
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              flexWrap: "wrap",
              gap: "10px",
              alignItems: "center",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
              <label style={{ fontWeight: 750, fontSize: "0.86rem", color: "#334155" }}>
                Report Date:
                <input
                  type="date"
                  value={reportDate}
                  onChange={(e) => setReportDate(e.target.value)}
                  className="spos-input"
                  style={{ width: "auto", marginLeft: "8px" }}
                />
              </label>
            </div>

            <button
              type="button"
              className="spos-chip-btn"
              onClick={() => {
                const header = "Bill No,Mode,Customer,Status,Payment,Amount,Date\n";
                const rows = reportData.dayBills
                  .map(
                    (b) =>
                      `"${b.id}","${b.tableOrMode}","${b.customerName.replace(/"/g, '""')}","${b.status}","${b.paymentLabel}",${b.amount.toFixed(2)},"${b.createdAt}"`,
                  )
                  .join("\n");
                downloadFile(
                  `aroma-staff-report-${reportDate}.csv`,
                  header + rows,
                  "text/csv;charset=utf-8;",
                );
              }}
            >
              <Download size={15} />
              Export CSV
            </button>
          </div>

          <div className="spos-reports-grid">
            <aside className="spos-report-sidebar">
              {(
                [
                  ["summary", "Today's Summary"],
                  ["items", "Items Sold Report"],
                  ["payments", "Payment Report"],
                  ["tax", "Tax (GST) Report"],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  className={`spos-report-nav-btn ${
                    reportSection === key ? "active" : ""
                  }`}
                  onClick={() => setReportSection(key)}
                >
                  {label}
                </button>
              ))}
            </aside>

            <div style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
              <div className="spos-kpi-row">
                <div className="spos-kpi-card">
                  <span>TOTAL SALES</span>
                  <strong>{formatCurrency(reportData.totalSales)}</strong>
                </div>
                <div className="spos-kpi-card">
                  <span>CASH COLLECTED</span>
                  <strong>{formatCurrency(reportData.totalCash)}</strong>
                </div>
                <div className="spos-kpi-card">
                  <span>UPI COLLECTED</span>
                  <strong>{formatCurrency(reportData.totalUpi)}</strong>
                </div>
                <div className="spos-kpi-card">
                  <span>GST COLLECTED</span>
                  <strong>{formatCurrency(reportData.totalTax)}</strong>
                </div>
              </div>

              {reportSection === "items" ? (
                <div className="spos-table-scroll">
                  <table className="spos-data-table">
                    <thead>
                      <tr>
                        <th>#</th>
                        <th>Item Name</th>
                        <th>Quantity Sold</th>
                        <th>Revenue</th>
                      </tr>
                    </thead>
                    <tbody>
                      {reportData.itemsSold.length === 0 ? (
                        <tr>
                          <td colSpan={4} style={{ textAlign: "center", color: "#64748b" }}>
                            No items sold on {reportDate}.
                          </td>
                        </tr>
                      ) : (
                        reportData.itemsSold.map((item, idx) => (
                          <tr key={item.name}>
                            <td>{idx + 1}</td>
                            <td>
                              <strong>{item.name}</strong>
                            </td>
                            <td>{item.quantity}</td>
                            <td>
                              <strong>{formatCurrency(item.revenue)}</strong>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="spos-table-scroll">
                  <table className="spos-data-table">
                    <thead>
                      <tr>
                        <th>Bill / Order</th>
                        <th>Mode</th>
                        <th>Customer</th>
                        <th>Payment</th>
                        <th>Tax</th>
                        <th>Total</th>
                      </tr>
                    </thead>
                    <tbody>
                      {reportData.dayBills.length === 0 ? (
                        <tr>
                          <td colSpan={6} style={{ textAlign: "center", color: "#64748b" }}>
                            No bills recorded on {reportDate}.
                          </td>
                        </tr>
                      ) : (
                        reportData.dayBills.map((bill) => (
                          <tr key={bill.id}>
                            <td>
                              <strong>{bill.id}</strong>
                            </td>
                            <td>{bill.tableOrMode}</td>
                            <td>{bill.customerName}</td>
                            <td>{bill.paymentLabel}</td>
                            <td>{formatCurrency(bill.taxAmount)}</td>
                            <td>
                              <strong>{formatCurrency(bill.amount)}</strong>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              )}
              {/* STAFF BLIND SHIFT CASH DRAWER RECONCILIATION */}
              <div
                style={{
                  border: "1px solid #cbd5e1",
                  borderRadius: "13px",
                  padding: "14px",
                  background: "#f8fafc",
                  display: "grid",
                  gap: "10px",
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "8px" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                    <ShieldCheck size={17} color="#0f766e" />
                    <strong style={{ fontSize: "0.94rem", color: "#0f172a" }}>
                      Close Shift / Cash Drawer Count ({reportDate})
                    </strong>
                  </div>
                  {securityConfig.blindCashClosingForStaff && role !== "admin" && (
                    <span
                      style={{
                        fontSize: "0.74rem",
                        fontWeight: 700,
                        padding: "3px 9px",
                        borderRadius: "999px",
                        background: "#fef3c7",
                        color: "#92400e",
                      }}
                    >
                      Blind Count Mode (Verified by Admin)
                    </span>
                  )}
                </div>

                {shiftCloseSuccess && (
                  <div className="spos-banner-notice" role="status">
                    {shiftCloseSuccess}
                  </div>
                )}

                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))",
                    gap: "8px",
                  }}
                >
                  <label style={{ fontSize: "0.78rem", fontWeight: 700, color: "#334155" }}>
                    Opening Float (₹)
                    <input
                      type="number"
                      min={0}
                      step="0.01"
                      className="spos-input"
                      value={openingCashInput}
                      onChange={(e) => setOpeningCashInput(e.target.value)}
                    />
                  </label>
                  <label style={{ fontSize: "0.78rem", fontWeight: 700, color: "#334155" }}>
                    Counted Drawer Cash (₹) *
                    <input
                      type="number"
                      min={0}
                      step="0.01"
                      className="spos-input"
                      placeholder="Physical cash count"
                      value={countedCashInput}
                      onChange={(e) => setCountedCashInput(e.target.value)}
                    />
                  </label>
                  <label style={{ fontSize: "0.78rem", fontWeight: 700, color: "#334155" }}>
                    Cash Expenses (₹)
                    <input
                      type="number"
                      min={0}
                      step="0.01"
                      className="spos-input"
                      value={cashExpensesInput}
                      onChange={(e) => setCashExpensesInput(e.target.value)}
                    />
                  </label>
                  <label style={{ fontSize: "0.78rem", fontWeight: 700, color: "#334155" }}>
                    Cash Withdrawals / Drops (₹)
                    <input
                      type="number"
                      min={0}
                      step="0.01"
                      className="spos-input"
                      value={cashWithdrawalInput}
                      onChange={(e) => setCashWithdrawalInput(e.target.value)}
                    />
                  </label>
                </div>

                <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "center" }}>
                  <input
                    type="text"
                    className="spos-input"
                    style={{ flex: 1, minWidth: "200px" }}
                    placeholder="Shift handover notes / expense remarks..."
                    value={shiftCloseNotes}
                    onChange={(e) => setShiftCloseNotes(e.target.value)}
                  />
                  <button
                    type="button"
                    className="spos-btn-primary"
                    disabled={shiftCloseSaving}
                    onClick={() => void handleSubmitShiftClose()}
                  >
                    <Lock size={14} />
                    {shiftCloseSaving ? "Submitting..." : "Submit Shift Cash Count"}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </section>
      )}

      {/* PAYMENT SETTLEMENT MODAL */}
      {settleModalOpen && (
        <div
          className="spos-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Payment Settlement"
        >
          <div className="spos-modal-card">
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
              }}
            >
              <div>
                <h2 style={{ margin: 0, fontSize: "1.15rem", color: "#0f172a" }}>
                  Counter Settlement{" "}
                  {settleTargetOrder
                    ? `• Order #${settleTargetOrder.id}`
                    : ""}
                </h2>
                <p style={{ margin: "3px 0 0", fontSize: "0.84rem", color: "#64748b" }}>
                  {settleTargetOrder && settleIncludesCartAddOns
                    ? `Table Due ${formatCurrency(
                        getOrderPendingDueTotal(settleTargetOrder),
                      )} + Counter Add-Ons ${formatCurrency(
                        payableDraftTotal,
                      )} · `
                    : ""}
                  Payable Total:{" "}
                  <strong style={{ color: "#0f766e", fontSize: "1.02rem" }}>
                    {formatCurrency(settlementTargetTotal)}
                  </strong>
                </p>
              </div>
              <button
                type="button"
                className="spos-qty-btn"
                onClick={() => setSettleModalOpen(false)}
              >
                <X size={16} />
              </button>
            </div>

            <div className="spos-pay-modes">
              <button
                type="button"
                className={`spos-pay-tile ${
                  !selectedSettlementPlatform && paymentMode === "cash"
                    ? "active"
                    : ""
                }`}
                onClick={() => {
                  setSelectedSettlementPlatform("");
                  setPaymentMode("cash");
                  setUpiConfirmed(false);
                }}
              >
                💵 Cash Payment
              </button>
              <button
                type="button"
                className={`spos-pay-tile ${
                  !selectedSettlementPlatform && paymentMode === "upi"
                    ? "active"
                    : ""
                }`}
                onClick={() => {
                  setSelectedSettlementPlatform("");
                  setPaymentMode("upi");
                }}
              >
                📱 Store UPI QR
              </button>
              <button
                type="button"
                className={`spos-pay-tile ${
                  !selectedSettlementPlatform && paymentMode === "split"
                    ? "active"
                    : ""
                }`}
                onClick={() => {
                  setSelectedSettlementPlatform("");
                  setPaymentMode("split");
                  setSplitCashInput(
                    String(Math.round((settlementTargetTotal / 2) * 100) / 100),
                  );
                }}
              >
                🔀 Split (Cash + UPI)
              </button>

              {Array.from(
                new Set([
                  ...(settings.customSettlementModes ?? ["Zomato", "Paytm"]),
                  ...(settings.customOrderChannels ?? []),
                ]),
              ).map((platform) => {
                const isSelected = selectedSettlementPlatform === platform;
                const icon =
                  platform.toLowerCase().includes("zomato") ||
                  platform.toLowerCase().includes("swiggy")
                    ? "🍽️"
                    : "💳";
                return (
                  <button
                    key={platform}
                    type="button"
                    className={`spos-pay-tile ${isSelected ? "active" : ""}`}
                    onClick={() => {
                      setSelectedSettlementPlatform(platform);
                      setPaymentMode("upi");
                      setUpiConfirmed(false);
                    }}
                  >
                    {icon} {platform}
                  </button>
                );
              })}
            </div>

            {!settleTargetOrder &&
              (settings.settlementFeatures?.enableExtraDiscount ||
                settings.settlementFeatures?.enableParcelCharge) && (
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))",
                    gap: "10px",
                    padding: "10px 12px",
                    borderRadius: "11px",
                    background: "#f8fafc",
                    border: "1px solid #e2e8f0",
                  }}
                >
                  {settings.settlementFeatures?.enableExtraDiscount && (
                    <label style={{ fontSize: "0.8rem", fontWeight: 700, color: "#334155" }}>
                      Extra Settlement Discount (₹)
                      <input
                        type="number"
                        min={0}
                        step="0.01"
                        className="spos-input"
                        placeholder="0"
                        value={settlementExtraDiscountInput}
                        onChange={(e) =>
                          setSettlementExtraDiscountInput(e.target.value)
                        }
                      />
                    </label>
                  )}
                  {settings.settlementFeatures?.enableParcelCharge && (
                    <label style={{ fontSize: "0.8rem", fontWeight: 700, color: "#334155" }}>
                      Parcel / Packing Charge (₹)
                      <input
                        type="number"
                        min={0}
                        step="0.01"
                        className="spos-input"
                        placeholder="0"
                        value={settlementParcelChargeInput}
                        onChange={(e) =>
                          setSettlementParcelChargeInput(e.target.value)
                        }
                      />
                    </label>
                  )}
                </div>
              )}

            {selectedSettlementPlatform && (
              <div
                style={{
                  padding: "11px 14px",
                  borderRadius: "11px",
                  background: "#fdf2f4",
                  border: "1px solid #f5c2cd",
                  color: "#6b1028",
                  fontSize: "0.84rem",
                  fontWeight: 700,
                }}
              >
                Settling via <strong>{selectedSettlementPlatform}</strong> · Recorded automatically under {selectedSettlementPlatform} in Sales Reports
              </div>
            )}

            {paymentMode === "cash" && (
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "1fr 1fr",
                  gap: "10px",
                }}
              >
                <label style={{ fontSize: "0.82rem", fontWeight: 700 }}>
                  Paid Amount (Cash Tendered)
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    className="spos-input"
                    placeholder={settlementTargetTotal.toFixed(2)}
                    value={cashTenderedInput}
                    onChange={(e) => setCashTenderedInput(e.target.value)}
                  />
                </label>

                <label style={{ fontSize: "0.82rem", fontWeight: 700 }}>
                  Return Amount (Change)
                  <input
                    type="text"
                    readOnly
                    className="spos-input"
                    value={formatCurrency(returnChangeAmount)}
                  />
                </label>
              </div>
            )}

            {paymentMode === "split" && (
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "1fr 1fr",
                  gap: "10px",
                }}
              >
                <label style={{ fontSize: "0.82rem", fontWeight: 700 }}>
                  Cash Portion (₹)
                  <input
                    type="number"
                    min={0}
                    max={settlementTargetTotal}
                    step="0.01"
                    className="spos-input"
                    value={splitCashInput}
                    onChange={(e) => setSplitCashInput(e.target.value)}
                  />
                </label>
                <label style={{ fontSize: "0.82rem", fontWeight: 700 }}>
                  UPI Portion (₹)
                  <input
                    type="text"
                    readOnly
                    className="spos-input"
                    value={formatCurrency(paymentBreakdown.upiAmount)}
                  />
                </label>
              </div>
            )}

            {paymentBreakdown.upiAmount > 0 && (
              <div
                style={{
                  padding: "12px",
                  border: "1px solid #e2e8f0",
                  borderRadius: "11px",
                  background: "#f8fafc",
                  display: "flex",
                  flexDirection: "column",
                  gap: "8px",
                }}
              >
                {(upiUri || settings.upiQrImage) && (
                  <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
                    {upiUri ? (
                      <QRCodeSVG value={upiUri} size={82} />
                    ) : settings.upiQrImage ? (
                      <img
                        src={settings.upiQrImage}
                        alt="UPI QR"
                        style={{ width: "82px", height: "82px", objectFit: "contain" }}
                      />
                    ) : null}
                    <div>
                      <strong>
                        UPI Due: {formatCurrency(paymentBreakdown.upiAmount)}
                      </strong>
                      <div style={{ fontSize: "0.82rem", color: "#64748b" }}>
                        {settings.upiId || "Scan store UPI QR"}
                      </div>
                    </div>
                  </div>
                )}

                <input
                  type="text"
                  className="spos-input"
                  placeholder="Payment Reference No / UTR (optional)"
                  value={upiReferenceInput}
                  onChange={(e) => setUpiReferenceInput(e.target.value)}
                />

                <label
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: "8px",
                    fontSize: "0.83rem",
                    fontWeight: 700,
                  }}
                >
                  <input
                    type="checkbox"
                    checked={upiConfirmed}
                    onChange={(e) => setUpiConfirmed(e.target.checked)}
                  />
                  {selectedSettlementPlatform
                    ? `Confirmed ${formatCurrency(paymentBreakdown.upiAmount)} settled via ${selectedSettlementPlatform}`
                    : `Confirmed ${formatCurrency(paymentBreakdown.upiAmount)} received in store UPI app`}
                </label>
              </div>
            )}

            {role === "admin" && (
              <div
                style={{
                  border: "1px dashed #cbd5e1",
                  borderRadius: "12px",
                  padding: "10px 12px",
                  background: "#f8fafc",
                  display: "flex",
                  flexDirection: "column",
                  gap: "10px",
                }}
              >
                <button
                  type="button"
                  onClick={() => setAdminSettlementOpen((prev) => !prev)}
                  style={{
                    border: "none",
                    background: "transparent",
                    padding: 0,
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    fontSize: "0.82rem",
                    fontWeight: 800,
                    color: "#0f172a",
                    cursor: "pointer",
                  }}
                >
                  <span>⚙️ Admin: Add Buttons &amp; Features to Counter Settlement</span>
                  <span>{adminSettlementOpen ? "▲ Hide" : "▼ Customize"}</span>
                </button>

                {adminSettlementOpen && (
                  <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                    <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                      <input
                        type="text"
                        className="spos-input"
                        style={{ flex: "1 1 180px" }}
                        placeholder="Add button (e.g. Swiggy, PhonePe, Card)"
                        value={newSettlementModeInput}
                        onChange={(e) => setNewSettlementModeInput(e.target.value)}
                      />
                      <button
                        type="button"
                        className="spos-btn-primary"
                        onClick={() => {
                          const cleaned = newSettlementModeInput.trim().slice(0, 32);
                          if (!cleaned) return;
                          const existingModes =
                            settings.customSettlementModes ?? ["Zomato", "Paytm"];
                          const existingChannels =
                            settings.customOrderChannels ?? [];
                          const nextModes = existingModes.some(
                            (m) => m.toLowerCase() === cleaned.toLowerCase(),
                          )
                            ? existingModes
                            : [...existingModes, cleaned];
                          const nextChannels = existingChannels.some(
                            (c) => c.toLowerCase() === cleaned.toLowerCase(),
                          )
                            ? existingChannels
                            : [...existingChannels, cleaned];
                          setNewSettlementModeInput("");
                          void updateSettings({
                            customSettlementModes: nextModes,
                            customOrderChannels: nextChannels,
                          }).then((ok) =>
                            setSettlementCustomizeMsg(
                              ok
                                ? `Added "${cleaned}" button to Counter Settlement & Sales Reports!`
                                : "Could not save settlement button.",
                            ),
                          );
                        }}
                      >
                        + Add Button
                      </button>
                    </div>

                    <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
                      {(settings.customSettlementModes ?? ["Zomato", "Paytm"]).map(
                        (m) => (
                          <span
                            key={`admin-settle-chip-${m}`}
                            style={{
                              display: "inline-flex",
                              alignItems: "center",
                              gap: "6px",
                              padding: "4px 10px",
                              borderRadius: "999px",
                              background: "#ffffff",
                              border: "1px solid #cbd5e1",
                              fontSize: "0.76rem",
                              fontWeight: 700,
                            }}
                          >
                            {m}
                            <button
                              type="button"
                              aria-label={`Remove ${m}`}
                              style={{
                                border: "none",
                                background: "transparent",
                                color: "#b91c1c",
                                cursor: "pointer",
                                fontWeight: 800,
                                padding: 0,
                              }}
                              onClick={() => {
                                const nextModes = (
                                  settings.customSettlementModes ?? [
                                    "Zomato",
                                    "Paytm",
                                  ]
                                ).filter((x) => x !== m);
                                if (selectedSettlementPlatform === m) {
                                  setSelectedSettlementPlatform("");
                                  setPaymentMode("cash");
                                }
                                void updateSettings({
                                  customSettlementModes: nextModes,
                                }).then((ok) =>
                                  setSettlementCustomizeMsg(
                                    ok ? `Removed "${m}" from Counter Settlement.` : "",
                                  ),
                                );
                              }}
                            >
                              ×
                            </button>
                          </span>
                        ),
                      )}
                    </div>

                    <div style={{ display: "flex", gap: "14px", flexWrap: "wrap", fontSize: "0.8rem", fontWeight: 700 }}>
                      <label style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}>
                        <input
                          type="checkbox"
                          checked={
                            settings.settlementFeatures?.enableExtraDiscount ??
                            true
                          }
                          onChange={(e) =>
                            void updateSettings({
                              settlementFeatures: {
                                ...settings.settlementFeatures,
                                enableExtraDiscount: e.target.checked,
                              },
                            })
                          }
                        />
                        Show Extra Settlement Discount (₹)
                      </label>

                      <label style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}>
                        <input
                          type="checkbox"
                          checked={
                            settings.settlementFeatures?.enableParcelCharge ??
                            false
                          }
                          onChange={(e) =>
                            void updateSettings({
                              settlementFeatures: {
                                ...settings.settlementFeatures,
                                enableParcelCharge: e.target.checked,
                              },
                            })
                          }
                        />
                        Show Parcel / Packing Charge (₹)
                      </label>
                    </div>

                    {settlementCustomizeMsg && (
                      <small style={{ color: "#0f766e", fontWeight: 700 }}>
                        ✓ {settlementCustomizeMsg}
                      </small>
                    )}
                  </div>
                )}
              </div>
            )}

            {errorMessage && (
              <div className="spos-banner-error" role="alert">
                {errorMessage}
              </div>
            )}

            <div
              style={{
                display: "flex",
                justifyContent: "flex-end",
                gap: "10px",
                flexWrap: "wrap",
              }}
            >
              <button
                type="button"
                className="spos-btn-secondary"
                onClick={() => setSettleModalOpen(false)}
              >
                Close
              </button>
              <button
                type="button"
                className="spos-btn-primary"
                disabled={isBusy}
                onClick={() => void handleConfirmSettlement(false)}
              >
                {isBusy ? "Saving..." : "Save & Settle Bill"}
              </button>
              <button
                type="button"
                className="spos-btn-primary is-green"
                disabled={isBusy}
                onClick={() => void handleConfirmSettlement(true)}
              >
                <Printer size={15} />
                {isBusy ? "Saving..." : "Print & Settle Bill"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* RECEIPT VIEWER MODAL */}
      {activeReceipt && (
        <div
          className="spos-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Receipt"
        >
          <div className="spos-modal-card" style={{ maxWidth: "460px" }}>
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
              }}
            >
              <strong>Receipt #{activeReceipt.receiptNumber}</strong>
              <button
                type="button"
                className="spos-qty-btn"
                onClick={() => setActiveReceipt(null)}
              >
                <X size={16} />
              </button>
            </div>

            <pre className="spos-receipt-pre">
              {formatPosReceiptText(activeReceipt, settings)}
            </pre>

            {shareFeedback && (
              <p style={{ margin: 0, fontSize: "0.82rem", color: "#0f766e" }}>
                {shareFeedback}
              </p>
            )}

            <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
              <button
                type="button"
                className="spos-btn-primary is-green"
                onClick={() => window.print()}
              >
                <Printer size={15} />
                Print
              </button>
              <button
                type="button"
                className="spos-btn-secondary"
                onClick={() =>
                  downloadFile(
                    `${activeReceipt.receiptNumber}.txt`,
                    formatPosReceiptText(activeReceipt, settings),
                    "text/plain;charset=utf-8;",
                  )
                }
              >
                <Download size={15} />
                Download
              </button>
              <button
                type="button"
                className="spos-btn-secondary"
                onClick={() => void handleShareReceipt(activeReceipt)}
              >
                <Share2 size={15} />
                Share
              </button>
              <a
                href={buildPosWhatsAppUrl(activeReceipt, settings.restaurantName)}
                target="_blank"
                rel="noopener noreferrer"
                className="spos-btn-primary is-green"
                style={{ textDecoration: "none" }}
              >
                <MessageCircle size={15} />
                WhatsApp
              </a>
            </div>
          </div>
        </div>
      )}

      {scanModalOpen && (
        <div
          className="spos-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Scan Barcode"
        >
          <div className="spos-modal-card" style={{ maxWidth: "440px" }}>
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
              }}
            >
              <strong>Scan or Enter Barcode / Item Code</strong>
              <button
                type="button"
                className="spos-qty-btn"
                onClick={() => setScanModalOpen(false)}
              >
                <X size={16} />
              </button>
            </div>

            <video
              ref={scanVideoRef}
              muted
              playsInline
              style={{
                width: "100%",
                maxHeight: "220px",
                borderRadius: "10px",
                background: "#0f172a",
                objectFit: "cover",
              }}
            />

            {cameraScanStatus && (
              <p style={{ margin: 0, fontSize: "0.82rem", color: "#475569" }}>
                {cameraScanStatus}
              </p>
            )}

            <form
              style={{ display: "flex", gap: "8px" }}
              onSubmit={(e) => {
                e.preventDefault();
                if (!scanCodeInput.trim()) return;
                if (addItemByBarcodeValue(scanCodeInput)) {
                  setScanCodeInput("");
                  setScanModalOpen(false);
                } else {
                  setCameraScanStatus(
                    `No item matched barcode/code "${scanCodeInput.trim()}".`,
                  );
                }
              }}
            >
              <input
                type="text"
                autoFocus
                className="spos-input"
                placeholder="Scan USB barcode or type code..."
                value={scanCodeInput}
                onChange={(e) => setScanCodeInput(e.target.value)}
              />
              <button type="submit" className="spos-btn-primary is-green">
                Add Item
              </button>
            </form>
          </div>
        </div>
      )}

      {activeOrderSlip && (
        <OrderSlipModal
          key={`${activeOrderSlip.id}-${activeOrderSlipMode}-${activeKotBatchId ?? "all"}`}
          order={activeOrderSlip}
          settings={settings}
          tableNumber={
            activeOrderSlip.tableId
              ? getTableById(activeOrderSlip.tableId)?.number
              : undefined
          }
          autoPrint={autoPrintOrderSlip}
          defaultMode={activeOrderSlipMode}
          kotBatchId={activeKotBatchId}
          onClose={() => {
            setActiveOrderSlip(null);
            setActiveKotBatchId(undefined);
            setAutoPrintOrderSlip(false);
          }}
        />
      )}

      {kotReviewModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Review KOT Before Sending"
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 1250,
            background: "rgba(15, 23, 42, 0.56)",
            display: "grid",
            placeItems: "center",
            padding: "16px",
          }}
        >
          <div
            style={{
              width: "100%",
              maxWidth: "500px",
              maxHeight: "88vh",
              background: "#ffffff",
              borderRadius: "16px",
              boxShadow: "0 20px 50px rgba(15, 23, 42, 0.28)",
              display: "flex",
              flexDirection: "column",
              overflow: "hidden",
            }}
          >
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                padding: "15px 18px",
                background: "#f0fdfa",
                borderBottom: "1px solid #99f6e4",
              }}
            >
              <div>
                <strong style={{ fontSize: "1rem", color: "#0f766e" }}>
                  Review KOT Before Sending to Kitchen
                </strong>
                <div style={{ fontSize: "0.8rem", color: "#115e59" }}>
                  Check for accidentally tapped items — edit or remove before printing KOT.
                </div>
              </div>
              <button
                type="button"
                onClick={() => setKotReviewModalOpen(false)}
                aria-label="Close KOT review"
                style={{ border: "none", background: "transparent", cursor: "pointer", color: "#64748b" }}
              >
                <X size={18} />
              </button>
            </div>

            <div style={{ padding: "14px 18px", overflowY: "auto", display: "grid", gap: "10px" }}>
              <div style={{ fontSize: "0.84rem", fontWeight: 700, color: "#334155" }}>
                Service:{" "}
                {effectiveServiceMode === "dine-in"
                  ? `Dine-In · Table ${selectedTable?.number ?? effectiveTableId}`
                  : effectiveServiceMode === "room-service"
                    ? `Room Service · ${activeRoomOrder?.roomServiceName ?? "Partner Room"}`
                    : effectiveServiceMode === "waiting-lounge"
                      ? `Waiting Lounge (${partySize} guests)`
                      : "Pick Up / Takeaway"}
                {activeRunningOrder ? ` · Adding to #${activeRunningOrder.id}` : ""}
              </div>

              {cartLines.map((line) => (
                <div
                  key={`kot-preview-${line.lineId}`}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: "10px",
                    padding: "9px 11px",
                    borderRadius: "10px",
                    border: "1px solid #e2e8f0",
                    background: "#f8fafc",
                  }}
                >
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontWeight: 700, fontSize: "0.9rem" }}>{line.name}</div>
                    {line.note && (
                      <div style={{ fontSize: "0.76rem", color: "#64748b" }}>
                        Note: {line.note}
                      </div>
                    )}
                  </div>

                  <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                    <button
                      type="button"
                      className="spos-mini-icon-btn"
                      onClick={() => updateLineQty(line.lineId, line.quantity - 1)}
                      aria-label={`Decrease ${line.name}`}
                    >
                      <Minus size={13} />
                    </button>
                    <strong style={{ minWidth: "24px", textAlign: "center" }}>
                      {line.quantity}
                    </strong>
                    <button
                      type="button"
                      className="spos-mini-icon-btn"
                      onClick={() => updateLineQty(line.lineId, line.quantity + 1)}
                      aria-label={`Increase ${line.name}`}
                    >
                      <Plus size={13} />
                    </button>
                    <button
                      type="button"
                      className="spos-mini-icon-btn"
                      onClick={() => updateLineQty(line.lineId, 0)}
                      title="Remove item"
                    >
                      <Trash2 size={13} color="#dc2626" />
                    </button>
                  </div>
                </div>
              ))}
            </div>

            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                gap: "10px",
                padding: "14px 18px",
                borderTop: "1px solid #e2e8f0",
                background: "#ffffff",
              }}
            >
              <button
                type="button"
                className="spos-btn-secondary"
                onClick={() => setKotReviewModalOpen(false)}
              >
                <Pencil size={15} />
                Edit in Cart
              </button>

              <button
                type="button"
                className="spos-btn-primary is-green"
                disabled={isBusy || cartLines.length === 0}
                onClick={() => {
                  setKotReviewModalOpen(false);
                  void executeSaveOrderOrKot();
                }}
              >
                <Printer size={15} />
                Confirm &amp; Print KOT
              </button>
            </div>
          </div>
        </div>
      )}

      {pendingStaffReasonAction && (
        <StaffReasonModal
          title={pendingStaffReasonAction.title}
          actionSummary={pendingStaffReasonAction.actionSummary}
          defaultStaffName=""
          defaultReason={pendingStaffReasonAction.defaultReason || ""}
          confirmLabel={pendingStaffReasonAction.confirmLabel}
          onCancel={() => setPendingStaffReasonAction(null)}
          onConfirm={(result) => {
            const action = pendingStaffReasonAction;
            setPendingStaffReasonAction(null);
            void action.onApprove(result);
          }}
        />
      )}
    </div>
  );
}
