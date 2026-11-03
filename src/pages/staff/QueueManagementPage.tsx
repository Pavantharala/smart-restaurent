
import { useMemo, useState } from "react";

import {
  CheckCircle,
  Hash,
  Ticket,
  Users,
  XCircle,
  AlertCircle,
} from "lucide-react";

import { useQueue } from "../../context/QueueContext";
import { useTable } from "../../context/TableContext";
import "./QueueManagementPage.css";

type QueueFeedback = {
  type: "success" | "error";
  message: string;
};

export default function QueueManagementPage() {
  const {
    queue,
    assignTable,
    changeAssignedTable,
    markAsSeated,
    cancelQueueEntry,
  } = useQueue();

  const { tables } = useTable();

  const [selectedTables, setSelectedTables] = useState<
    Record<string, string>
  >({});

  const [feedback, setFeedback] = useState<
    Record<string, QueueFeedback>
  >({});

  const activeQueue = useMemo(
    () =>
      queue
        .filter(
          (entry) =>
            entry.status === "waiting" ||
            entry.status === "table-ready",
        )
        .sort((a, b) => a.position - b.position),
    [queue],
  );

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

  const showFeedback = (
    entryId: string,
    type: QueueFeedback["type"],
    message: string,
  ) => {
    setFeedback((current) => ({
      ...current,
      [entryId]: { type, message },
    }));
  };

  const handleAssignTable = (entryId: string) => {
    const tableId = selectedTables[entryId];

    if (!tableId) {
      showFeedback(entryId, "error", "Please select a table first.");
      return;
    }

    const entry = queue.find((item) => item.id === entryId);
    const table = tables.find((item) => item.id === tableId);

    if (!entry || entry.status !== "waiting") {
      showFeedback(entryId, "error", "This queue entry is no longer waiting.");
      return;
    }

    if (!table || table.status !== "available" || table.orderId) {
      showFeedback(entryId, "error", "That table is no longer available. Please select another table.");
      return;
    }

    if (table.capacity < entry.partySize) {
      showFeedback(entryId, "error", "The selected table does not fit this party.");
      return;
    }

    const success = assignTable(entryId, tableId);

    if (success) {
      setSelectedTables((current) => ({
        ...current,
        [entryId]: "",
      }));
      showFeedback(
        entryId,
        "success",
        `Table ${table.number} assigned to ${entry.queueToken}. Confirm seating when the customer is ready.`,
      );
    } else {
      showFeedback(
        entryId,
        "error",
        "Table assignment failed. The table may be reserved or unavailable for this time slot.",
      );
    }
  };

  const handleChangeTable = (entryId: string) => {
    const tableId = selectedTables[entryId];

    if (!tableId) {
      showFeedback(entryId, "error", "Please select a replacement table.");
      return;
    }

    const success = changeAssignedTable(entryId, tableId);

    if (success) {
      const table = tables.find((item) => item.id === tableId);

      setSelectedTables((current) => ({
        ...current,
        [entryId]: "",
      }));

      showFeedback(
        entryId,
        "success",
        `Table changed${table ? ` to Table ${table.number}` : ""}.`,
      );
    } else {
      showFeedback(
        entryId,
        "error",
        "Table change failed. The existing assignment has been preserved.",
      );
    }
  };

  const handleConfirmSeating = (entryId: string) => {
    const entry = queue.find((item) => item.id === entryId);
    const success = markAsSeated(entryId);

    if (success) {
      showFeedback(
        entryId,
        "success",
        `Seating confirmed for ${entry?.queueToken ?? "this customer"}.`,
      );
    } else {
      showFeedback(
        entryId,
        "error",
        "Seating failed. Check the assigned table, order and reservation status.",
      );
    }
  };

  const handleCancel = (entryId: string) => {
    const success = cancelQueueEntry(entryId);

    if (success) {
      showFeedback(entryId, "success", "Queue entry cancelled.");
    } else {
      showFeedback(
        entryId,
        "error",
        "Cancellation failed. Check the queue and table status.",
      );
    }
  };

  return (
    <section className="staff-queue-page">
      <header className="staff-queue-header">
        <div>
          <p className="staff-queue-eyebrow">STAFF OPERATIONS</p>
          <h1>Waiting Queue</h1>
          <p>Manage customers waiting for restaurant tables.</p>
        </div>
      </header>

      <div className="staff-queue-summary">
        <div className="staff-queue-summary-card">
          <div className="staff-queue-summary-icon">
            <Users size={21} />
          </div>
          <div>
            <strong>{waitingCount}</strong>
            <span>Waiting</span>
          </div>
        </div>

        <div className="staff-queue-summary-card">
          <div className="staff-queue-summary-icon">
            <CheckCircle size={21} />
          </div>
          <div>
            <strong>{tableReadyCount}</strong>
            <span>Table Ready</span>
          </div>
        </div>
      </div>

      {activeQueue.length === 0 ? (
        <div className="staff-queue-empty">
          <Ticket size={42} />
          <h2>No active queue</h2>
          <p>There are currently no customers waiting for a table.</p>
        </div>
      ) : (
        <div className="staff-queue-list">
          {activeQueue.map((entry) => {
            const assignedTable = entry.assignedTableId
              ? tables.find((table) => table.id === entry.assignedTableId)
              : undefined;

            const suitableTables = availableTables.filter(
              (table) => table.capacity >= entry.partySize,
            );

            const message = feedback[entry.id];

            return (
              <article key={entry.id} className="staff-queue-card">
                <div className="staff-queue-card-header">
                  <div>
                    <span className="staff-queue-position">
                      Queue Position #{entry.position}
                    </span>
                    <h2>{entry.queueToken}</h2>
                  </div>

                  <span
                    className={
                      entry.status === "waiting"
                        ? "staff-queue-status waiting"
                        : "staff-queue-status ready"
                    }
                  >
                    {entry.status === "waiting" ? "Waiting" : "Table Ready"}
                  </span>
                </div>

                <div className="staff-queue-identification">
                  <div>
                    <Ticket size={17} />
                    <span>Queue Token</span>
                    <strong>{entry.queueToken}</strong>
                  </div>

                  <div>
                    <Hash size={17} />
                    <span>Order ID</span>
                    <strong>{entry.orderId ?? "—"}</strong>
                  </div>
                </div>

                <div className="staff-queue-info-grid">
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
                </div>

                {message && (
                  <div
                    role="status"
                    className={`staff-queue-feedback ${message.type}`}
                  >
                    {message.type === "success" ? (
                      <CheckCircle size={17} />
                    ) : (
                      <AlertCircle size={17} />
                    )}
                    <span>{message.message}</span>
                  </div>
                )}

                <div className="staff-queue-actions">
                  {entry.status === "waiting" && (
                    <>
                      <select
                        aria-label={`Select table for ${entry.queueToken}`}
                        value={selectedTables[entry.id] ?? ""}
                        onChange={(event) => {
                          setSelectedTables((current) => ({
                            ...current,
                            [entry.id]: event.target.value,
                          }));
                          setFeedback((current) => {
                            const next = { ...current };
                            delete next[entry.id];
                            return next;
                          });
                        }}
                      >
                        <option value="">Select a table</option>
                        {suitableTables.map((table) => (
                          <option key={table.id} value={table.id}>
                            Table {table.number} — {table.capacity} seats
                          </option>
                        ))}
                      </select>

                      <button
                        type="button"
                        className="staff-queue-seat-button"
                        disabled={!selectedTables[entry.id]}
                        onClick={() => handleAssignTable(entry.id)}
                      >
                        <CheckCircle size={16} />
                        Confirm Table Assignment
                      </button>

                      {suitableTables.length === 0 && (
                        <p role="status">
                          No available table currently fits this party.
                        </p>
                      )}

                      <button
                        type="button"
                        className="staff-queue-cancel-button"
                        onClick={() => handleCancel(entry.id)}
                      >
                        <XCircle size={16} />
                        Cancel
                      </button>
                    </>
                  )}

                  {entry.status === "table-ready" && (
                    <>
                      <select
                        aria-label={`Change table for ${entry.queueToken}`}
                        value={selectedTables[entry.id] ?? ""}
                        onChange={(event) =>
                          setSelectedTables((current) => ({
                            ...current,
                            [entry.id]: event.target.value,
                          }))
                        }
                      >
                        <option value="">Change Table</option>
                        {suitableTables
                          .filter(
                            (table) => table.id !== entry.assignedTableId,
                          )
                          .map((table) => (
                            <option key={table.id} value={table.id}>
                              Table {table.number} — {table.capacity} seats
                            </option>
                          ))}
                      </select>

                      <button
                        type="button"
                        onClick={() => handleChangeTable(entry.id)}
                        disabled={!selectedTables[entry.id]}
                      >
                        Confirm Table Change
                      </button>

                      <button
                        type="button"
                        className="staff-queue-seat-button"
                        onClick={() => handleConfirmSeating(entry.id)}
                      >
                        <CheckCircle size={16} />
                        Confirm Seating
                      </button>

                      <button
                        type="button"
                        className="staff-queue-cancel-button"
                        onClick={() => handleCancel(entry.id)}
                      >
                        <XCircle size={16} />
                        Cancel
                      </button>
                    </>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
