
import { useEffect, useState } from "react";

import {
  BedDouble,
  CheckCircle,
  Clock,
  Coffee,
  Wrench,
  Plus,
  Power,
  Printer,
  Trash2,
} from "lucide-react";

import { QRCodeSVG } from "qrcode.react";

import { useAuth } from "../../context/AuthContext";
import { useTable } from "../../context/TableContext";
import { useOrder } from "../../context/OrderContext";
import { useSettings } from "../../context/SettingsContext";
import type { CafeTable, TableStatus } from "../../types/Table";
import type { LodgeRoom } from "../../types/Room";
import {
  buildRoomQrUrl,
  createLodgeRoomInFirestore,
  deleteLodgeRoomInFirestore,
  releaseLodgeRoomOrder,
  subscribeToLodgeRooms,
  toggleLodgeRoomEnabledInFirestore,
} from "../../services/roomFirestore";
import AddTableForm from "../../components/admin/AddTableForm";
import TakeawayQrCard from "../../components/orders/TakeawayQrCard";

import "./AdminTablesPage.css";

export default function AdminTablesPage() {
  const { user, role } = useAuth();
  const {
    tables,
    updateTableStatus,
    setTableEnabled,
    releaseTable,
    makeTableAvailable,
  } = useTable();

  const { orders, completeOrderForTableRelease } = useOrder();
  const { settings } = useSettings();

  const [releasingTableId, setReleasingTableId] = useState<string | null>(null);
  const [lodgeRooms, setLodgeRooms] = useState<LodgeRoom[]>([]);
  const [lodgeNameInput, setLodgeNameInput] = useState("");
  const [roomNumberInput, setRoomNumberInput] = useState("");
  const [roomServiceLabelInput, setRoomServiceLabelInput] = useState("");
  const [roomSaving, setRoomSaving] = useState(false);
  const [roomError, setRoomError] = useState("");

  useEffect(() => {
    if (!user?.uid || user.uid.startsWith("local-") || (role !== "admin" && role !== "staff")) {
      return undefined;
    }
    const unsubscribe = subscribeToLodgeRooms(
      (rooms) => {
        setRoomError("");
        setLodgeRooms(rooms);
      },
      (err) => setRoomError(err.message || "Could not load partner lodge rooms."),
    );
    return unsubscribe;
  }, [user?.uid, role]);

  // Tracks whether one table, all table QR codes, Takeaway QR, or Room QR should print.
  const [printTarget, setPrintTarget] = useState<
    string | "all" | "takeaway" | "all-rooms" | null
  >(null);

  // Create the customer URL associated with a table QR token.
  const getTableQrUrl = (qrToken: string) =>
    `${window.location.origin}/?table=${encodeURIComponent(qrToken)}`;

  // Start printing after React applies the selected print layout.
  useEffect(() => {
    if (!printTarget) return;

    const handleAfterPrint = () => {
      setPrintTarget(null);
    };

    window.addEventListener("afterprint", handleAfterPrint);

    const printTimer = window.setTimeout(() => {
      window.print();
    }, 150);

    return () => {
      window.clearTimeout(printTimer);
      window.removeEventListener("afterprint", handleAfterPrint);
    };
  }, [printTarget]);

  const availableCount = tables.filter(
    (table) => table.isEnabled !== false && table.status === "available",
  ).length;

  const occupiedCount = tables.filter(
    (table) => table.status === "occupied",
  ).length;

  const reservedCount = tables.filter(
    (table) => table.status === "reserved",
  ).length;

  const cleaningCount = tables.filter(
    (table) => table.status === "cleaning",
  ).length;

  const enabledCount = tables.filter(
    (table) => table.isEnabled !== false,
  ).length;

  const disabledCount = tables.length - enabledCount;

  const statusLabel: Record<TableStatus, string> = {
    available: "Available",
    occupied: "Occupied",
    reserved: "Reserved",
    cleaning: "Cleaning",
  };

  const getStatusIcon = (status: TableStatus) => {
    switch (status) {
      case "available":
        return <CheckCircle size={20} />;

      case "occupied":
        return <Coffee size={20} />;

      case "reserved":
        return <Clock size={20} />;

      case "cleaning":
        return <Wrench size={20} />;

      default:
        return null;
    }
  };

  const findActiveOrderForTable = (table: CafeTable) => {
    if (table.orderId) {
      const linked = orders.find((order) => order.id === table.orderId);
      if (
        linked &&
        linked.status !== "completed" &&
        linked.status !== "cancelled"
      ) {
        return linked;
      }
    }

    return orders.find(
      (order) =>
        order.type === "dine-in" &&
        order.tableId === table.id &&
        order.status !== "completed" &&
        order.status !== "cancelled",
    );
  };

  const handleSetTableAvailable = async (tableId: string) => {
    const table = tables.find((item) => item.id === tableId);

    if (!table) {
      console.error("Smart Cafe: Table not found:", tableId);
      return;
    }

    const activeOrder = findActiveOrderForTable(table);

    if (table.status === "cleaning" && !activeOrder && !table.orderId) {
      const confirmed = window.confirm(
        `Has Table ${table.number} been cleaned and is it ready for customers?`,
      );

      if (!confirmed) return;

      const released = releaseTable(table.id);
      if (!released) {
        makeTableAvailable(table.id);
      }
      return;
    }

    const promptMessage = activeOrder
      ? `Table ${table.number} has active order ${activeOrder.id}. Complete its order (and mark paid) and set Table ${table.number} to Available?`
      : `Set Table ${table.number} directly to Available?`;

    const confirmed = window.confirm(promptMessage);
    if (!confirmed) return;

    setReleasingTableId(table.id);

    try {
      if (activeOrder) {
        const completed = await completeOrderForTableRelease(activeOrder.id);

        if (!completed) {
          window.alert(
            `Could not complete order ${activeOrder.id} in Firestore. Please check permissions or try from Orders.`,
          );
          return;
        }
      }

      const freed = makeTableAvailable(table.id);

      if (!freed) {
        window.alert(
          `Unable to change Table ${table.number} to Available. Please refresh and try again.`,
        );
      }
    } finally {
      setReleasingTableId(null);
    }
  };

  const handleStatusChange = (
    tableId: string,
    requestedStatus: TableStatus,
  ) => {
    const table = tables.find((item) => item.id === tableId);

    if (!table) {
      console.error("Smart Cafe: Table not found:", tableId);
      return;
    }

    if (table.status === requestedStatus) return;

    if (requestedStatus === "available") {
      void handleSetTableAvailable(table.id);
      return;
    }

    const activeOrder = findActiveOrderForTable(table);

    if (activeOrder && requestedStatus !== "occupied") {
      window.alert(
        `Table ${table.number} has active order ${activeOrder.id}. Use "Complete Order & Set Available" or complete the order first.`,
      );
      return;
    }

    updateTableStatus(table.id, requestedStatus);
  };

  const handleToggleEnabled = (tableId: string) => {
    const table = tables.find((item) => item.id === tableId);

    if (!table) {
      window.alert("Table not found. Please refresh the page.");
      return;
    }

    const currentlyEnabled = table.isEnabled !== false;
    const nextEnabled = !currentlyEnabled;

    if (!nextEnabled && table.orderId) {
      window.alert(
        `Table ${table.number} has active order ${table.orderId}. Complete or cancel the order before disabling this table.`,
      );
      return;
    }

    const confirmed = window.confirm(
      nextEnabled
        ? `Enable Table ${table.number} for new customer assignments?`
        : `Disable Table ${table.number} for new customer assignments? Existing reservations will not be automatically cancelled.`,
    );

    if (!confirmed) return;

    const updated = setTableEnabled(table.id, nextEnabled);

    if (!updated) {
      window.alert(
        `Unable to ${nextEnabled ? "enable" : "disable"} Table ${table.number}. Please check its current state and active order.`,
      );
    }
  };

  const handleCreateLodgeRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    if (role !== "admin" || !user?.uid) {
      setRoomError("Only Admin can generate Partner Lodge Room QR codes.");
      return;
    }

    setRoomError("");
    setRoomSaving(true);
    try {
      await createLodgeRoomInFirestore({
        lodgeName: lodgeNameInput,
        roomNumber: roomNumberInput,
        roomServiceName: roomServiceLabelInput || undefined,
        adminUid: user.uid,
      });
      setRoomNumberInput("");
      setRoomServiceLabelInput("");
    } catch (err) {
      setRoomError(
        err instanceof Error ? err.message : "Failed to create room QR.",
      );
    } finally {
      setRoomSaving(false);
    }
  };

  const handleToggleRoomEnabled = async (room: LodgeRoom) => {
    if (role !== "admin" || !user?.uid) return;
    try {
      await toggleLodgeRoomEnabledInFirestore(
        room.id,
        !room.isEnabled,
        user.uid,
      );
    } catch (err) {
      window.alert(
        err instanceof Error ? err.message : "Could not update room status.",
      );
    }
  };

  const handleDeleteRoom = async (room: LodgeRoom) => {
    if (role !== "admin") return;
    if (
      !window.confirm(
        `Delete Room QR for "${room.roomServiceName}"? Printed QRs for this room will stop identifying it.`,
      )
    ) {
      return;
    }
    try {
      await deleteLodgeRoomInFirestore(room.id);
    } catch (err) {
      window.alert(
        err instanceof Error ? err.message : "Could not delete room QR.",
      );
    }
  };

  const handleReleaseRoom = async (room: LodgeRoom, linkedOrderId?: string) => {
    if (role !== "admin" && role !== "staff") return;
    try {
      if (linkedOrderId) {
        const linked = orders.find((o) => o.id === linkedOrderId);
        if (linked && linked.status !== "completed" && linked.status !== "cancelled") {
          const ok = await completeOrderForTableRelease(linked.id);
          if (!ok) {
            window.alert(
              `Order #${linked.id} could not be completed. Confirm payment first in Orders/Payments before releasing ${room.roomServiceName}.`,
            );
            return;
          }
        }
      }
      await releaseLodgeRoomOrder(room.id);
    } catch (err) {
      window.alert(
        err instanceof Error ? err.message : "Could not release room QR.",
      );
    }
  };

  const isPrintingRoomsOnly =
    printTarget === "all-rooms" ||
    (typeof printTarget === "string" && printTarget.startsWith("room:"));

  return (
    <div
      className={`admin-page ${
        printTarget ? "admin-page-print-mode" : ""
      }`}
    >
      <div className={`admin-page-header${isPrintingRoomsOnly ? " print-hidden" : ""}`}>
        <div>
          <h1>Table & Room QR Management</h1>
          <p>
            Monitor table status, generate QR codes for dining tables, and manage Partner Lodge room service QRs.
          </p>
        </div>
      </div>

      {/* Add new table */}
      <div className={isPrintingRoomsOnly ? "print-hidden" : undefined}>
        <AddTableForm />
      </div>

      {/* Physical table status summary */}
      <div className={`admin-summary-grid${isPrintingRoomsOnly ? " print-hidden" : ""}`}>
        <div className="admin-summary-card">
          <span>Available</span>
          <strong>{availableCount}</strong>
        </div>

        <div className="admin-summary-card">
          <span>Occupied</span>
          <strong>{occupiedCount}</strong>
        </div>

        <div className="admin-summary-card">
          <span>Reserved</span>
          <strong>{reservedCount}</strong>
        </div>

        <div className="admin-summary-card">
          <span>Cleaning</span>
          <strong>{cleaningCount}</strong>
        </div>
      </div>

      {/* Booking and order eligibility summary */}
      <div className="admin-summary-grid">
        <div className="admin-summary-card">
          <span>Enabled for New Assignments</span>
          <strong>{enabledCount}</strong>
        </div>

        <div className="admin-summary-card">
          <span>Disabled for New Assignments</span>
          <strong>{disabledCount}</strong>
        </div>
      </div>

      {/* Table management and QR codes */}
      <section className={`admin-table-section${isPrintingRoomsOnly ? " print-hidden" : ""}`}>
        <div style={{ marginBottom: "18px" }}>
          <TakeawayQrCard
            restaurantName={settings.restaurantName}
            onPrint={() => setPrintTarget("takeaway")}
            printHidden={Boolean(
              printTarget &&
                printTarget !== "all" &&
                printTarget !== "takeaway",
            )}
          />
        </div>

        <div
          className={`admin-section-header${
            printTarget === "takeaway" ? " print-hidden" : ""
          }`}
        >
          <div>
            <h2>All Tables</h2>
            <p>
              {tables.length} tables configured in the restaurant.
              Disabling a table does not change its physical status.
            </p>
          </div>

          <button
            type="button"
            className="admin-table-print-all"
            onClick={() => setPrintTarget("all")}
            disabled={tables.length === 0}
          >
            <Printer size={17} />
            Print All QR Codes
          </button>
        </div>

        <div className="admin-table-grid">
          {tables.map((table) => {
            const isEnabled = table.isEnabled !== false;

            return (
              <article
                key={table.id}
                className={`admin-table-card status-${table.status} ${
                  printTarget &&
                  printTarget !== "all" &&
                  printTarget !== table.id
                    ? "print-hidden"
                    : ""
                }`}
              >
                {/* Table heading */}
                <div className="admin-table-card-header">
                  <div>
                    <span className="admin-table-number">
                      Table {table.number}
                    </span>

                    <span className="admin-table-id">
                      {table.id}
                    </span>
                  </div>

                  <div className="admin-table-status-icon">
                    {getStatusIcon(table.status)}
                  </div>
                </div>

                {/* Table information */}
                <div className="admin-table-info">
                  <div>
                    <span>Capacity</span>
                    <strong>{table.capacity} people</strong>
                  </div>

                  <div>
                    <span>Physical Status</span>
                    <strong>{statusLabel[table.status]}</strong>
                  </div>

                  <div>
                    <span>Availability Control</span>
                    <strong>
                      {isEnabled ? "Enabled" : "Disabled"}
                    </strong>
                  </div>

                  <div>
                    <span>QR Token</span>
                    <strong>{table.qrToken}</strong>
                  </div>

                  <div>
                    <span>Order</span>
                    <strong>
                      {table.orderId ?? "No active order"}
                    </strong>
                  </div>
                </div>

                {/* Automatically generated table QR code */}
                <div className="admin-table-qr">
                  <div className="admin-table-qr-image">
                    <QRCodeSVG
                      value={getTableQrUrl(table.qrToken)}
                      size={172}
                      level="M"
                      includeMargin
                      title={`QR code for Table ${table.number}`}
                    />
                  </div>

                  <div className="admin-table-qr-details">
                    <strong>
                      Table {table.number} QR Code
                    </strong>

                    <span>
                      Scan to open this table's customer menu.
                    </span>

                    <small>Token: {table.qrToken}</small>

                    <button
                      type="button"
                      className="admin-table-print-button"
                      onClick={() => setPrintTarget(table.id)}
                    >
                      <Printer size={16} />
                      Print QR
                    </button>
                  </div>
                </div>

                {/* Enable or disable table */}
                <div className="admin-table-actions">
                  <button
                    type="button"
                    className="admin-table-toggle"
                    aria-pressed={!isEnabled}
                    onClick={() => handleToggleEnabled(table.id)}
                  >
                    <Power size={16} />
                    {isEnabled ? "Disable Table" : "Enable Table"}
                  </button>

                  {table.orderId && (
                    <p role="status">
                      This table has an active order and cannot be
                      disabled.
                    </p>
                  )}
                </div>

                {/* Physical table status */}
                <div className="admin-table-actions">
                  {table.status !== "available" && (
                    <button
                      type="button"
                      className="admin-table-release-btn"
                      disabled={releasingTableId === table.id}
                      onClick={() => void handleSetTableAvailable(table.id)}
                    >
                      <CheckCircle size={16} />
                      {releasingTableId === table.id
                        ? "Updating..."
                        : findActiveOrderForTable(table)
                          ? "Complete Order & Set Available"
                          : "Set Available"}
                    </button>
                  )}

                  <label htmlFor={`status-${table.id}`}>
                    Change Physical Status
                  </label>

                  <select
                    id={`status-${table.id}`}
                    value={table.status}
                    disabled={releasingTableId === table.id}
                    onChange={(event) =>
                      handleStatusChange(
                        table.id,
                        event.target.value as TableStatus,
                      )
                    }
                  >
                    <option value="available">Available</option>
                    <option value="occupied">Occupied</option>
                    <option value="reserved">Reserved</option>
                    <option value="cleaning">Cleaning</option>
                  </select>
                </div>
              </article>
            );
          })}
        </div>
      </section>

      {/* Partner Lodge Room Service QR Codes (Admin Only) */}
      <section
        className={`admin-table-section${
          printTarget &&
          printTarget !== "all" &&
          printTarget !== "all-rooms" &&
          !(typeof printTarget === "string" && printTarget.startsWith("room:"))
            ? " print-hidden"
            : ""
        }`}
        style={{ marginTop: "28px" }}
      >
        <div
          className={`admin-section-header${
            printTarget && printTarget !== "all" && printTarget !== "all-rooms"
              ? " print-hidden"
              : ""
          }`}
        >
          <div>
            <h2>
              <BedDouble
                size={20}
                style={{ verticalAlign: "text-bottom", marginRight: "8px" }}
              />
              Partner Lodge Room Service QRs (Admin Only)
            </h2>
            <p>
              Generate room-specific QRs for partnered lodges. Orders display the Room Service Name on bills & KOTs and require staff/admin call verification before cooking.
            </p>
          </div>

          <button
            type="button"
            className="admin-table-print-all"
            onClick={() => setPrintTarget("all-rooms")}
            disabled={lodgeRooms.length === 0}
          >
            <Printer size={17} />
            Print All Room QRs
          </button>
        </div>

        {role === "admin" && (
          <form
            onSubmit={handleCreateLodgeRoom}
            className={printTarget ? "print-hidden" : undefined}
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))",
              gap: "12px",
              padding: "16px",
              marginBottom: "18px",
              borderRadius: "14px",
              border: "1px solid var(--border-color, #e5e7eb)",
              background: "var(--surface-muted, #f8fafc)",
              alignItems: "end",
            }}
          >
            <div>
              <label
                htmlFor="lodge-name-input"
                style={{ display: "block", fontSize: "0.82rem", fontWeight: 600, marginBottom: "4px" }}
              >
                Partner Lodge Name *
              </label>
              <input
                id="lodge-name-input"
                type="text"
                required
                placeholder="e.g., Sri Sai Lodge"
                value={lodgeNameInput}
                onChange={(e) => setLodgeNameInput(e.target.value)}
                style={{ width: "100%", padding: "8px 10px", borderRadius: "8px", border: "1px solid #cbd5e1" }}
              />
            </div>

            <div>
              <label
                htmlFor="room-number-input"
                style={{ display: "block", fontSize: "0.82rem", fontWeight: 600, marginBottom: "4px" }}
              >
                Room Number / Name *
              </label>
              <input
                id="room-number-input"
                type="text"
                required
                placeholder="e.g., 104 or Suite B"
                value={roomNumberInput}
                onChange={(e) => setRoomNumberInput(e.target.value)}
                style={{ width: "100%", padding: "8px 10px", borderRadius: "8px", border: "1px solid #cbd5e1" }}
              />
            </div>

            <div>
              <label
                htmlFor="room-service-label-input"
                style={{ display: "block", fontSize: "0.82rem", fontWeight: 600, marginBottom: "4px" }}
              >
                Bill Display Label (Optional)
              </label>
              <input
                id="room-service-label-input"
                type="text"
                placeholder={
                  lodgeNameInput && roomNumberInput
                    ? `${lodgeNameInput.trim()} - Room ${roomNumberInput.trim()}`
                    : "e.g., Sri Sai Lodge - Room 104"
                }
                value={roomServiceLabelInput}
                onChange={(e) => setRoomServiceLabelInput(e.target.value)}
                style={{ width: "100%", padding: "8px 10px", borderRadius: "8px", border: "1px solid #cbd5e1" }}
              />
            </div>

            <button
              type="submit"
              disabled={roomSaving}
              className="admin-table-print-all"
              style={{ justifyContent: "center" }}
            >
              <Plus size={17} />
              {roomSaving ? "Creating..." : "Generate Room QR"}
            </button>

            {roomError && (
              <p style={{ gridColumn: "1 / -1", color: "#b91c1c", margin: 0, fontSize: "0.85rem" }}>
                {roomError}
              </p>
            )}
          </form>
        )}

        {lodgeRooms.length === 0 ? (
          <p className={printTarget ? "print-hidden" : undefined} style={{ color: "#64748b" }}>
            No Partner Lodge rooms configured yet. Add a lodge name and room number above to generate a printable Room Service QR code.
          </p>
        ) : (
          <div className="admin-table-grid">
            {lodgeRooms.map((room) => {
              const roomUrl = buildRoomQrUrl(room);
              const liveRoomOrder =
                orders.find(
                  (o) =>
                    o.id === room.activeOrderId &&
                    o.status !== "completed" &&
                    o.status !== "cancelled",
                ) ??
                orders.find(
                  (o) =>
                    o.type === "room-service" &&
                    o.roomId === room.id &&
                    o.status !== "completed" &&
                    o.status !== "cancelled",
                );
              const occupiedOrderId =
                liveRoomOrder?.id ?? room.activeOrderId;
              const isHiddenForPrint = Boolean(
                printTarget &&
                  printTarget !== "all" &&
                  printTarget !== "all-rooms" &&
                  printTarget !== `room:${room.id}`,
              );

              return (
                <article
                  key={room.id}
                  className={`admin-table-card ${
                    occupiedOrderId
                      ? "status-occupied"
                      : room.isEnabled
                        ? "status-available"
                        : "status-cleaning"
                  }${isHiddenForPrint ? " print-hidden" : ""}`}
                >
                  <div className="admin-table-card-header">
                    <div>
                      <span className="admin-table-number">
                        {room.roomServiceName}
                      </span>
                      <span className="admin-table-id">
                        {room.lodgeName} · Room {room.roomNumber}
                        {occupiedOrderId
                          ? ` • Occupied (Order #${occupiedOrderId})`
                          : room.isEnabled
                            ? " • Available for Room QR"
                            : " • Disabled"}
                      </span>
                    </div>
                    <div className="admin-table-status-icon">
                      <BedDouble size={18} />
                    </div>
                  </div>

                  <div className="admin-table-qr">
                    <div className="admin-table-qr-image">
                      <QRCodeSVG
                        value={roomUrl}
                        size={172}
                        level="M"
                        includeMargin
                        title={`QR code for ${room.roomServiceName}`}
                      />
                    </div>

                    <div className="admin-table-qr-details">
                      <strong>{settings.restaurantName || "Aroma Bakery"}</strong>

                      <span>
                        {room.lodgeName} &bull; Room {room.roomNumber}
                      </span>

                      <small>
                        Scan to order &bull; Call Verification Required
                      </small>

                      <button
                        type="button"
                        className="admin-table-print-button"
                        onClick={() => setPrintTarget(`room:${room.id}`)}
                      >
                        <Printer size={16} />
                        Print Room QR
                      </button>
                    </div>
                  </div>

                  {(role === "admin" || role === "staff") && (
                    <div className="admin-table-actions">
                      {occupiedOrderId && (
                        <button
                          type="button"
                          className="admin-table-toggle"
                          style={{
                            background: "#ecfdf5",
                            color: "#065f46",
                            borderColor: "#6ee7b7",
                          }}
                          onClick={() =>
                            void handleReleaseRoom(room, occupiedOrderId)
                          }
                        >
                          <CheckCircle size={16} />
                          {liveRoomOrder
                            ? `Complete & Release (${occupiedOrderId})`
                            : "Release Room QR"}
                        </button>
                      )}

                      {role === "admin" && (
                        <>
                          <button
                            type="button"
                            className="admin-table-toggle"
                            onClick={() => void handleToggleRoomEnabled(room)}
                          >
                            <Power size={16} />
                            {room.isEnabled ? "Disable Room QR" : "Enable Room QR"}
                          </button>

                          <button
                            type="button"
                            className="admin-table-toggle"
                            style={{ color: "#b91c1c" }}
                            onClick={() => void handleDeleteRoom(room)}
                          >
                            <Trash2 size={16} />
                            Delete Room
                          </button>
                        </>
                      )}
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
