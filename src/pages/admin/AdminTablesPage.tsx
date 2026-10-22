
import {
  CheckCircle,
  Clock,
  Coffee,
  Wrench,
  Power,
} from "lucide-react";

import { useTable } from "../../context/TableContext";
import type { TableStatus } from "../../types/Table";

export default function AdminTablesPage() {
  const {
    tables,
    updateTableStatus,
    setTableEnabled,
    releaseTable,
  } = useTable();

  // Count tables by their physical status.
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

  // Count enabled and disabled tables separately from physical status.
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

  // Handle changes to the physical table status.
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

    if (requestedStatus === "available" && table.orderId) {
      window.alert(
        `Table ${table.number} is connected to order ${table.orderId}. Complete or cancel the order first.`,
      );
      return;
    }

    if (
      requestedStatus === "available" &&
      table.status !== "cleaning"
    ) {
      window.alert(
        `Table ${table.number} must be marked Cleaning before it can become Available.`,
      );
      return;
    }

    if (
      requestedStatus === "available" &&
      table.status === "cleaning"
    ) {
      const confirmed = window.confirm(
        `Has Table ${table.number} been cleaned and is it ready for customers?`,
      );

      if (!confirmed) return;

      const released = releaseTable(table.id);

      if (!released) {
        window.alert(
          `Unable to release Table ${table.number}. Check its current status and order connection.`,
        );
      }

      return;
    }

    updateTableStatus(table.id, requestedStatus);
  };

  // Enable or disable a table for new customer assignments.
  const handleToggleEnabled = (tableId: string) => {
    const table = tables.find((item) => item.id === tableId);

    if (!table) {
      window.alert("Table not found. Please refresh the page.");
      return;
    }

    const currentlyEnabled = table.isEnabled !== false;
    const nextEnabled = !currentlyEnabled;

    // An order-owned table must remain enabled until its order ends.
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
    <div className="admin-page">
      <div className="admin-page-header">
        <div>
          <h1>Table Management</h1>
          <p>
            Monitor table status and control which tables accept new
            customer assignments.
          </p>
        </div>
      </div>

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

      <section className="admin-table-section">
        <div className="admin-section-header">
          <div>
            <h2>All Tables</h2>
            <p>
              {tables.length} tables configured in the restaurant.
              Disabling a table does not change its physical status.
            </p>
          </div>
        </div>

        <div className="admin-table-grid">
          {tables.map((table) => {
            const isEnabled = table.isEnabled !== false;

            return (
              <article
                key={table.id}
                className={`admin-table-card status-${table.status}`}
              >
                {/* Table header */}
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

                {/* Enable/disable control */}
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

                {/* Physical status control */}
                <div className="admin-table-actions">
                  <label htmlFor={`status-${table.id}`}>
                    Change Physical Status
                  </label>

                  <select
                    id={`status-${table.id}`}
                    value={table.status}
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
