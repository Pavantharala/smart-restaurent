
// =========================================================
// SMART CAFE - STAFF HISTORY PAGE
// =========================================================
//
// Read-only view of historical events.
//
// Includes:
// - All Activity
// - Orders
// - Tables & Queue
// - Reservations
// - Search
// - Date filtering
//
// This page never modifies operational records.
// =========================================================

import {
  useCallback,
  useEffect,
  useMemo,
  useState,
} from "react";

import {
  getStaffHistoryEvents,
  STAFF_HISTORY_STORAGE_KEY,
} from "../../utils/staffHistory";

import type {
  StaffHistoryCategory,
  StaffHistoryEvent,
} from "../../types/StaffHistory";

import "./StaffHistoryPage.css";

type HistoryFilter =
  | "all"
  | StaffHistoryCategory
  | "tables-queue";

const FILTERS: {
  value: HistoryFilter;
  label: string;
}[] = [
  { value: "all", label: "All Activity" },
  { value: "order", label: "Orders" },
  { value: "tables-queue", label: "Tables & Queue" },
  { value: "reservation", label: "Reservations" },
];

function formatTimestamp(timestamp: string): string {
  const date = new Date(timestamp);

  if (Number.isNaN(date.getTime())) {
    return "Unknown date";
  }

  return date.toLocaleString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function getCategoryLabel(
  category: StaffHistoryCategory,
): string {
  switch (category) {
    case "order":
      return "Order";

    case "queue":
      return "Queue";

    case "table":
      return "Table";

    case "reservation":
      return "Reservation";

    default:
      return "Activity";
  }
}

function getCategoryClass(
  category: StaffHistoryCategory,
): string {
  return `history-category history-category-${category}`;
}

export default function StaffHistoryPage() {
  // Load existing history once when the page initializes.
  const [events, setEvents] = useState<StaffHistoryEvent[]>(
    () => getStaffHistoryEvents(),
  );

  const [activeFilter, setActiveFilter] =
    useState<HistoryFilter>("all");

  const [search, setSearch] = useState("");

  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");

  // Refresh history when an update event is received.
  const refreshHistory = useCallback(() => {
    setEvents(getStaffHistoryEvents());
  }, []);

  useEffect(() => {
    // Custom event updates history in the current tab.
    const handleHistoryUpdated = () => {
      refreshHistory();
    };

    // Storage event updates history when another tab
    // changes the history store.
    const handleStorage = (event: StorageEvent) => {
      if (
        event.key === STAFF_HISTORY_STORAGE_KEY ||
        event.key === null
      ) {
        refreshHistory();
      }
    };

    window.addEventListener(
      "smart-cafe-history-updated",
      handleHistoryUpdated,
    );

    window.addEventListener("storage", handleStorage);

    // Remove listeners when the page unmounts.
    return () => {
      window.removeEventListener(
        "smart-cafe-history-updated",
        handleHistoryUpdated,
      );

      window.removeEventListener(
        "storage",
        handleStorage,
      );
    };
  }, [refreshHistory]);

  // Apply category, search, and date filters.
  const filteredEvents = useMemo(() => {
    const normalizedSearch = search
      .trim()
      .toLowerCase();

    return events.filter((event) => {
      // Category filter.
      if (activeFilter === "tables-queue") {
        if (
          event.category !== "table" &&
          event.category !== "queue"
        ) {
          return false;
        }
      } else if (
        activeFilter !== "all" &&
        event.category !== activeFilter
      ) {
        return false;
      }

      // Search by title, description, or related record ID.
      if (normalizedSearch) {
        const searchableText = [
          event.title,
          event.description,
          event.entityId ?? "",
          getCategoryLabel(event.category),
        ]
          .join(" ")
          .toLowerCase();

        if (!searchableText.includes(normalizedSearch)) {
          return false;
        }
      }

      // Date filters use the visitor's local date.
      const eventDate = new Date(event.timestamp);

      if (fromDate) {
        const startDate = new Date(
          `${fromDate}T00:00:00`,
        );

        if (eventDate < startDate) {
          return false;
        }
      }

      if (toDate) {
        const endDate = new Date(
          `${toDate}T23:59:59.999`,
        );

        if (eventDate > endDate) {
          return false;
        }
      }

      return true;
    });
  }, [
    events,
    activeFilter,
    search,
    fromDate,
    toDate,
  ]);

  // Reset all active filters.
  const resetFilters = () => {
    setActiveFilter("all");
    setSearch("");
    setFromDate("");
    setToDate("");
  };

  return (
    <section className="staff-history-page">
      <header className="history-page-header">
        <div>
          <p className="history-eyebrow">
            SMART CAFE / OPERATIONS
          </p>

          <h1>Staff History</h1>

          <p className="history-subtitle">
            Review recorded activity across cafe operations.
          </p>
        </div>

        <button
          type="button"
          className="history-refresh-button"
          onClick={refreshHistory}
        >
          Refresh
        </button>
      </header>

      <div className="history-summary">
        <div className="history-summary-card">
          <span className="history-summary-label">
            Total recorded events
          </span>

          <strong>{events.length}</strong>
        </div>

        <div className="history-summary-card">
          <span className="history-summary-label">
            Matching events
          </span>

          <strong>{filteredEvents.length}</strong>
        </div>
      </div>

      <div className="history-panel">
        <div className="history-tabs" role="tablist">
          {FILTERS.map((filter) => (
            <button
              key={filter.value}
              type="button"
              role="tab"
              aria-selected={activeFilter === filter.value}
              className={
                activeFilter === filter.value
                  ? "history-tab active"
                  : "history-tab"
              }
              onClick={() => setActiveFilter(filter.value)}
            >
              {filter.label}
            </button>
          ))}
        </div>

        <div className="history-filters">
          <label className="history-search-field">
            <span>Search activity</span>

            <input
              type="search"
              value={search}
              onChange={(event) =>
                setSearch(event.target.value)
              }
              placeholder="Search event, record ID..."
            />
          </label>

          <label className="history-date-field">
            <span>From date</span>

            <input
              type="date"
              value={fromDate}
              max={toDate || undefined}
              onChange={(event) =>
                setFromDate(event.target.value)
              }
            />
          </label>

          <label className="history-date-field">
            <span>To date</span>

            <input
              type="date"
              value={toDate}
              min={fromDate || undefined}
              onChange={(event) =>
                setToDate(event.target.value)
              }
            />
          </label>

          <button
            type="button"
            className="history-reset-button"
            onClick={resetFilters}
          >
            Reset
          </button>
        </div>

        {filteredEvents.length === 0 ? (
          <div className="history-empty-state">
            <div className="history-empty-icon">↻</div>

            <h2>No history found</h2>

            {events.length === 0 ? (
              <p>
                No activity has been recorded yet.
                History will appear after recording is
                connected to the operational workflows.
              </p>
            ) : (
              <p>
                Try changing your search or date filters.
              </p>
            )}
          </div>
        ) : (
          <div className="history-event-list">
            {filteredEvents.map((event) => (
              <article
                key={event.id}
                className="history-event"
              >
                <div className="history-event-marker" />

                <div className="history-event-content">
                  <div className="history-event-top">
                    <span
                      className={getCategoryClass(
                        event.category,
                      )}
                    >
                      {getCategoryLabel(event.category)}
                    </span>

                    <time
                      className="history-event-time"
                      dateTime={event.timestamp}
                    >
                      {formatTimestamp(event.timestamp)}
                    </time>
                  </div>

                  <h3>{event.title}</h3>

                  <p>{event.description}</p>

                  {event.entityId && (
                    <span className="history-record-id">
                      Record: {event.entityId}
                    </span>
                  )}
                </div>
              </article>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
