
import { useEffect, useState } from "react";

import {
  CheckCircle,
  Clock,
  Coffee,
  Wrench,
  Power,
  Printer,
} from "lucide-react";

import { QRCodeSVG } from "qrcode.react";

import { useTable } from "../../context/TableContext";
import { useOrder } from "../../context/OrderContext";
import { useSettings } from "../../context/SettingsContext";
import type { CafeTable, TableStatus } from "../../types/Table";
import AddTableForm from "../../components/admin/AddTableForm";
import TakeawayQrCard from "../../components/orders/TakeawayQrCard";

import "./AdminTablesPage.css";

export default function AdminTablesPage() {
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

  // Tracks whether one table, all table QR codes, or Takeaway QR should print.
  const [printTarget, setPrintTarget] = useState<
    string | "all" | "takeaway" | null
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
    (table) => table.status === "available",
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

  return (
    <div
      className={`admin-page ${
        printTarget ? "admin-page-print-mode" : ""
      }`}
    >
      <div className="admin-page-header">
        <div>
          <h1>Table Management</h1>
          <p>
            Monitor table status and control which tables accept new
            customer assignments.
          </p>
        </div>
      </div>

      {/* Add new table */}
      <AddTableForm />

      {/* Physical table status summary */}
      <div className="admin-summary-grid">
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
      <section className="admin-table-section">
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
                      size={160}
                      level="H"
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
    </div>
  );
}
