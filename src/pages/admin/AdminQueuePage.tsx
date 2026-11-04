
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
import { useReservation } from "../../context/ReservationContext";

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
  const { getReservationById } = useReservation();

  const [filter, setFilter] = useState<QueueFilter>("active");

  // Only show enabled, available tables without active orders.
  // QueueContext performs the final assignment validation.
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

  // Assign a table. Reservation-linked entries must use
  // the exact table attached to their reservation.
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

    if (!table || !availableTables.some((item) => item.id === tableId)) {
      alert(
        "This table is no longer available. Please refresh and try again.",
      );
      return;
    }

    if (table.capacity < entry.partySize) {
      alert("This table does not have enough seats.");
      return;
    }

    if (entry.reservationId) {
      const reservation = getReservationById(entry.reservationId);

      if (
        !reservation ||
        reservation.status !== "waiting" ||
        reservation.tableId !== tableId
      ) {
        alert(
          "This reservation must use its originally reserved table. Please verify the reservation.",
        );
        return;
      }
    }

    try {
      const assigned = assignTable(queueEntryId, tableId);

      if (assigned === false) {
        alert(
          "Table assignment was rejected. Please refresh and verify the queue and table status.",
        );
      }
    } catch (error) {
      console.error("Table assignment failed:", error);
      alert("Table assignment failed. Please refresh and try again.");
    }
  };

  // Reservation-linked queue entries cannot change to another table.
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

    if (!entry || entry.status !== "table-ready") {
      alert("This queue entry is no longer ready for a table change.");
      return;
    }

    if (entry.reservationId) {
      alert(
        "This customer has a reservation. Their reserved table cannot be changed through the queue.",
      );
      return;
    }

    if (!table || !availableTables.some((item) => item.id === tableId)) {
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
      const changed = changeAssignedTable(queueEntryId, tableId);

      if (changed === false) {
        alert(
          "The table change was rejected. Please refresh and verify the table status.",
        );
      }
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

      if (cancelled === false) {
        alert("The queue entry could not be cancelled.");
      }
    } catch (error) {
      console.error("Queue cancellation failed:", error);
      alert("Cancellation failed. Please refresh and try again.");
    }
  };

  // Seat the customer only when a valid assigned table exists.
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

    if (
      assignedTable.isEnabled === false ||
      assignedTable.orderId
    ) {
      alert(
        "The assigned table is no longer available for seating. Please verify its status.",
      );
      return;
    }

    if (entry.reservationId) {
      const reservation = getReservationById(entry.reservationId);

      if (
        !reservation ||
        reservation.status !== "waiting" ||
        reservation.tableId !== assignedTable.id
      ) {
        alert(
          "The linked reservation or its assigned table is no longer valid. Please verify the reservation.",
        );
        return;
      }
    }

    const confirmed = window.confirm(
      `Mark ${queueToken} as seated at Table ${assignedTable.number}?`,
    );

    if (!confirmed) {
      return;
    }

    try {
      const seated = markAsSeated(queueEntryId);

      if (seated === false) {
        alert(
          "The seating operation was rejected. Please verify the reservation and table status.",
        );
      }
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

            const linkedReservation = entry.reservationId
              ? getReservationById(entry.reservationId)
              : undefined;

            const canManage =
              entry.status === "waiting" ||
              entry.status === "table-ready";

            // Reservation-linked queue entries can only use
            // their reservation's designated table.
            const suitableTables = availableTables.filter((table) => {
              if (table.capacity < entry.partySize) {
                return false;
              }

              if (table.id === entry.assignedTableId) {
                return false;
              }

              if (entry.reservationId) {
                return (
                  linkedReservation?.status === "waiting" &&
                  linkedReservation.tableId === table.id
                );
              }

              return true;
            });

            const reservationProblem =
              Boolean(entry.reservationId) &&
              (
                !linkedReservation ||
                linkedReservation.status !== "waiting" ||
                !linkedReservation.tableId
              );

            const reservationTableAvailable =
              Boolean(entry.reservationId) &&
              Boolean(
                linkedReservation?.tableId &&
                availableTables.some(
                  (table) =>
                    table.id === linkedReservation.tableId &&
                    table.capacity >= entry.partySize,
                ),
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

                {/* RESERVATION INFORMATION */}
                {entry.reservationId && (
                  <div className="admin-queue-reservation-info">
                    <strong>Reservation-linked queue entry</strong>

                    <p>
                      Reserved table:{" "}
                      {linkedReservation?.tableId
                        ? tables.find(
                            (table) =>
                              table.id === linkedReservation.tableId,
                          )
                          ? `Table ${
                              tables.find(
                                (table) =>
                                  table.id === linkedReservation.tableId,
                              )?.number
                            }`
                          : "Reserved table not found"
                        : "Not available"}
                    </p>

                    {reservationProblem && (
                      <p>
                        Reservation details need verification before
                        assigning or seating this customer.
                      </p>
                    )}

                    {!reservationProblem &&
                      entry.status === "waiting" &&
                      !reservationTableAvailable && (
                        <p>
                          The reserved table is not currently available
                          for assignment. Please verify its status.
                        </p>
                      )}
                  </div>
                )}

                {/* ACTIONS */}
                {canManage && (
                  <div className="admin-queue-actions">
                    {entry.status === "waiting" && (
                      <select
                        key={`${entry.id}-${entry.status}`}
                        defaultValue=""
                        aria-label={`Assign table to ${entry.queueToken}`}
                        disabled={
                          reservationProblem ||
                          (
                            Boolean(entry.reservationId) &&
                            !reservationTableAvailable
                          )
                        }
                        onChange={(event) => {
                          const tableId = event.target.value;

                          if (!tableId) {
                            return;
                          }

                          handleAssignTable(entry.id, tableId);
                          event.target.value = "";
                        }}
                      >
                        <option value="">
                          {entry.reservationId
                            ? "Assign Reserved Table"
                            : "Assign Table"}
                        </option>

                        {suitableTables.map((table) => (
                          <option key={table.id} value={table.id}>
                            Table {table.number} — {table.capacity} seats
                          </option>
                        ))}
                      </select>
                    )}

                    {entry.status === "table-ready" && (
                      <>
                        {!entry.reservationId && (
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
                        )}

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
