
import { useMemo, useState } from "react";

import {
  CheckCircle,
  Hash,
  Ticket,
  Users,
  XCircle,
} from "lucide-react";

import { useQueue } from "../../context/QueueContext";
import { useTable } from "../../context/TableContext";

type QueueFilter =
  | "active"
  | "waiting"
  | "table-ready"
  | "history";

export default function AdminQueuePage() {
  const {
    queue,
    assignTable,
    changeAssignedTable,
    markAsSeated,
    cancelQueueEntry,
  } = useQueue();

  const { tables } = useTable();

  const [filter, setFilter] = useState<QueueFilter>("active");

  // Only show tables that are available and not linked to an order.
  // QueueContext still performs the final validation before assignment.
  const availableTables = useMemo(
    () =>
      tables.filter(
       (table) =>
      table.isEnabled !== false &&
      table.status === "available" &&
      !table.orderId, 
      ),
    [tables],
  );

  const waitingCount = queue.filter(
    (entry) => entry.status === "waiting",
  ).length;

  const tableReadyCount = queue.filter(
    (entry) => entry.status === "table-ready",
  ).length;

  const seatedCount = queue.filter(
    (entry) => entry.status === "seated",
  ).length;

  const cancelledCount = queue.filter(
    (entry) => entry.status === "cancelled",
  ).length;

  // Filter active queue entries or historical entries.
  const filteredQueue = useMemo(() => {
    let result = [...queue];

    if (filter === "active") {
      result = result.filter(
        (entry) =>
          entry.status === "waiting" ||
          entry.status === "table-ready",
      );
    } else if (filter === "waiting") {
      result = result.filter(
        (entry) => entry.status === "waiting",
      );
    } else if (filter === "table-ready") {
      result = result.filter(
        (entry) => entry.status === "table-ready",
      );
    } else if (filter === "history") {
      result = result.filter(
        (entry) =>
          entry.status === "seated" ||
          entry.status === "cancelled" ||
          entry.status === "completed",
      );
    }

    return result.sort((a, b) => {
      if (filter === "history") {
        return (
          new Date(b.joinedAt).getTime() -
          new Date(a.joinedAt).getTime()
        );
      }

      return a.position - b.position;
    });
  }, [queue, filter]);

  // Assign a table. QueueContext validates its current state.
  const handleAssignTable = (
    queueEntryId: string,
    tableId: string,
  ) => {
    const entry = queue.find(
      (item) => item.id === queueEntryId,
    );

    const table = tables.find(
      (item) => item.id === tableId,
    );

    if (!entry || entry.status !== "waiting") {
      alert("This queue entry is no longer waiting.");
      return;
    }

    if (
      !table ||
      table.status !== "available" ||
      table.orderId
    ) {
      alert(
        "This table is no longer available. Please select another table.",
      );
      return;
    }

    if (table.capacity < entry.partySize) {
      alert("This table does not have enough seats.");
      return;
    }

    try {
      assignTable(queueEntryId, tableId);
    } catch (error) {
      console.error("Table assignment failed:", error);
      alert("Table assignment failed. Please refresh and try again.");
    }
  };

  // Change a table only when the queue entry is still table-ready.
  const handleChangeTable = (
    queueEntryId: string,
    tableId: string,
  ) => {
    const entry = queue.find(
      (item) => item.id === queueEntryId,
    );

    const table = tables.find(
      (item) => item.id === tableId,
    );

    if (
      !entry ||
      entry.status !== "table-ready"
    ) {
      alert("This queue entry is no longer ready for a table change.");
      return;
    }

    if (
      !table ||
      table.status !== "available" ||
      table.orderId
    ) {
      alert(
        "This table is no longer available. Please select another table.",
      );
      return;
    }

    if (table.capacity < entry.partySize) {
      alert("This table does not have enough seats.");
      return;
    }

    try {
      changeAssignedTable(queueEntryId, tableId);
    } catch (error) {
      console.error("Table change failed:", error);
      alert("Table change failed. Please refresh and try again.");
    }
  };

  // Cancel only active queue entries from this page.
  const handleCancel = (
    queueEntryId: string,
    queueToken: string,
  ) => {
    const entry = queue.find(
      (item) => item.id === queueEntryId,
    );

    if (
      !entry ||
      !["waiting", "table-ready"].includes(entry.status)
    ) {
      alert("Only active queue entries can be cancelled here.");
      return;
    }

    const confirmed = window.confirm(
      `Cancel queue entry ${queueToken}?`,
    );

    if (!confirmed) {
      return;
    }

    try {
      const cancelled = cancelQueueEntry(queueEntryId);

      // QueueContext may return false when cancellation is rejected.
      if (cancelled === false) {
        alert("The queue entry could not be cancelled.");
      }
    } catch (error) {
      console.error("Queue cancellation failed:", error);
      alert("Cancellation failed. Please refresh and try again.");
    }
  };

  // Seat the customer only when a valid assigned table still exists.
  const handleMarkAsSeated = (
    queueEntryId: string,
    queueToken: string,
  ) => {
    const entry = queue.find(
      (item) => item.id === queueEntryId,
    );

    if (!entry || entry.status !== "table-ready") {
      alert("This queue entry is no longer ready to be seated.");
      return;
    }

    const assignedTable = tables.find(
      (table) => table.id === entry.assignedTableId,
    );

    if (!entry.assignedTableId || !assignedTable) {
      alert("No valid table is assigned. Please assign a table first.");
      return;
    }

    const confirmed = window.confirm(
      `Mark ${queueToken} as seated at Table ${assignedTable.number}?`,
    );

    if (!confirmed) {
      return;
    }

    try {
      markAsSeated(queueEntryId);
    } catch (error) {
      console.error("Seating operation failed:", error);
      alert("The customer could not be marked as seated.");
    }
  };

  const getStatusLabel = (status: string) => {
    switch (status) {
      case "waiting":
        return "Waiting";
      case "table-ready":
        return "Table Ready";
      case "seated":
        return "Seated";
      case "cancelled":
        return "Cancelled";
      case "completed":
        return "Completed";
      default:
        return status;
    }
  };

  const getStatusClass = (status: string) => {
    switch (status) {
      case "waiting":
        return "admin-queue-status waiting";
      case "table-ready":
        return "admin-queue-status ready";
      case "seated":
        return "admin-queue-status seated";
      case "cancelled":
        return "admin-queue-status cancelled";
      case "completed":
        return "admin-queue-status completed";
      default:
        return "admin-queue-status";
    }
  };

  return (
    <section className="admin-queue-page">
      {/* HEADER */}
      <header className="admin-queue-header">
        <div>
          <p className="admin-queue-eyebrow">
            ADMINISTRATION
          </p>

          <h1>Waiting Queue</h1>

          <p>
            Monitor and manage customers waiting for restaurant tables.
          </p>
        </div>
      </header>

      {/* SUMMARY */}
      <div className="admin-queue-summary">
        <div className="admin-queue-summary-card">
          <div className="admin-queue-summary-icon">
            <Users size={21} />
          </div>

          <div>
            <strong>{waitingCount}</strong>
            <span>Waiting</span>
          </div>
        </div>

        <div className="admin-queue-summary-card">
          <div className="admin-queue-summary-icon">
            <CheckCircle size={21} />
          </div>

          <div>
            <strong>{tableReadyCount}</strong>
            <span>Table Ready</span>
          </div>
        </div>

        <div className="admin-queue-summary-card">
          <div className="admin-queue-summary-icon">
            <Users size={21} />
          </div>

          <div>
            <strong>{seatedCount}</strong>
            <span>Seated</span>
          </div>
        </div>

        <div className="admin-queue-summary-card">
          <div className="admin-queue-summary-icon">
            <XCircle size={21} />
          </div>

          <div>
            <strong>{cancelledCount}</strong>
            <span>Cancelled</span>
          </div>
        </div>
      </div>

      {/* FILTERS */}
      <div className="admin-queue-filters">
        <button
          type="button"
          className={filter === "active" ? "active" : ""}
          onClick={() => setFilter("active")}
        >
          Active Queue
        </button>

        <button
          type="button"
          className={filter === "waiting" ? "active" : ""}
          onClick={() => setFilter("waiting")}
        >
          Waiting
        </button>

        <button
          type="button"
          className={filter === "table-ready" ? "active" : ""}
          onClick={() => setFilter("table-ready")}
        >
          Table Ready
        </button>

        <button
          type="button"
          className={filter === "history" ? "active" : ""}
          onClick={() => setFilter("history")}
        >
          History
        </button>
      </div>

      {/* QUEUE CONTENT */}
      {filteredQueue.length === 0 ? (
        <div className="admin-queue-empty">
          <Ticket size={42} />
          <h2>No queue entries</h2>
          <p>
            There are no customers in this queue section.
          </p>
        </div>
      ) : (
        <div className="admin-queue-list">
          {filteredQueue.map((entry) => {
            const assignedTable = entry.assignedTableId
              ? tables.find(
                  (table) => table.id === entry.assignedTableId,
                )
              : undefined;

            const canManage =
              entry.status === "waiting" ||
              entry.status === "table-ready";

            const suitableTables = availableTables.filter(
              (table) =>
                table.capacity >= entry.partySize &&
                table.id !== entry.assignedTableId,
            );

            return (
              <article
                key={entry.id}
                className="admin-queue-card"
              >
                {/* CARD HEADER */}
                <div className="admin-queue-card-header">
                  <div>
                    <span className="admin-queue-position">
                      Queue Position #{entry.position}
                    </span>

                    <h2>{entry.queueToken}</h2>
                  </div>

                  <span className={getStatusClass(entry.status)}>
                    {getStatusLabel(entry.status)}
                  </span>
                </div>

                {/* IDENTIFICATION */}
                <div className="admin-queue-identification">
                  <div>
                    <Ticket size={17} />
                    <span>Queue Token</span>
                    <strong>{entry.queueToken}</strong>
                  </div>

                  <div>
                    <Hash size={17} />
                    <span>Order ID</span>
                    <strong>{entry.orderId || "—"}</strong>
                  </div>
                </div>

                {/* QUEUE INFORMATION */}
                <div className="admin-queue-info-grid">
                  <div>
                    <span>Party Size</span>
                    <strong>{entry.partySize}</strong>
                  </div>

                  <div>
                    <span>Position</span>
                    <strong>#{entry.position}</strong>
                  </div>

                  <div>
                    <span>Estimated Wait</span>
                    <strong>{entry.estimatedWaitMinutes} min</strong>
                  </div>

                  <div>
                    <span>Joined</span>
                    <strong>
                      {new Date(entry.joinedAt).toLocaleTimeString()}
                    </strong>
                  </div>

                  <div>
                    <span>Assigned Table</span>
                    <strong>
                      {assignedTable
                        ? `Table ${assignedTable.number}`
                        : "Not assigned"}
                    </strong>
                  </div>

                  <div>
                    <span>Notification</span>
                    <strong>
                      {entry.notifyWhenReady ? "Enabled" : "Disabled"}
                    </strong>
                  </div>
                </div>

                {/* ACTIONS */}
                {canManage && (
                  <div className="admin-queue-actions">
                    {entry.status === "waiting" && (
                      <select
                        key={`${entry.id}-${entry.status}`}
                        defaultValue=""
                        aria-label={`Assign table to ${entry.queueToken}`}
                        onChange={(event) => {
                          const tableId = event.target.value;

                          if (!tableId) {
                            return;
                          }

                          handleAssignTable(entry.id, tableId);
                          event.target.value = "";
                        }}
                      >
                        <option value="">Assign Table</option>

                        {suitableTables.map((table) => (
                          <option key={table.id} value={table.id}>
                            Table {table.number} — {table.capacity} seats
                          </option>
                        ))}
                      </select>
                    )}

                    {entry.status === "table-ready" && (
                      <>
                        <select
                          key={`${entry.id}-${entry.assignedTableId}`}
                          defaultValue=""
                          aria-label={`Change table for ${entry.queueToken}`}
                          onChange={(event) => {
                            const tableId = event.target.value;

                            if (!tableId) {
                              return;
                            }

                            handleChangeTable(entry.id, tableId);
                            event.target.value = "";
                          }}
                        >
                          <option value="">Change Table</option>

                          {suitableTables.map((table) => (
                            <option key={table.id} value={table.id}>
                              Table {table.number} — {table.capacity} seats
                            </option>
                          ))}
                        </select>

                        <button
                          type="button"
                          className="admin-queue-seat-button"
                          onClick={() =>
                            handleMarkAsSeated(
                              entry.id,
                              entry.queueToken,
                            )
                          }
                        >
                          <CheckCircle size={16} />
                          Mark Seated
                        </button>
                      </>
                    )}

                    <button
                      type="button"
                      className="admin-queue-cancel-button"
                      onClick={() =>
                        handleCancel(entry.id, entry.queueToken)
                      }
                    >
                      <XCircle size={16} />
                      Cancel
                    </button>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
