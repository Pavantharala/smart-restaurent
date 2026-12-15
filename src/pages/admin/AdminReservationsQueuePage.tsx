import { useState } from "react";
import { CalendarClock, Clock, Gamepad2, LayoutGrid } from "lucide-react";

import { useReservation } from "../../context/ReservationContext";
import { useQueue } from "../../context/QueueContext";
import { useTable } from "../../context/TableContext";
import { useGaming } from "../../context/GamingContext";

import AdminReservationsPage from "./AdminReservationsPage";
import AdminQueuePage from "./AdminQueuePage";
import AdminTablesPage from "./AdminTablesPage";
import AdminGamingPage from "./AdminGamingPage";

type HubTab = "reservations" | "queue" | "tables" | "gaming";

export default function AdminReservationsQueuePage() {
  const [activeTab, setActiveTab] = useState<HubTab>("reservations");

  const { reservations } = useReservation();
  const { queue } = useQueue();
  const { tables } = useTable();
  const { sessions } = useGaming();

  const activeReservationsCount = reservations.filter((item) =>
    ["pending", "confirmed", "waiting", "checked-in"].includes(item.status),
  ).length;
  const activeQueueCount = queue.filter(
    (item) => item.status === "waiting" || item.status === "table-ready",
  ).length;
  const occupiedTablesCount = tables.filter(
    (table) => table.status === "occupied",
  ).length;
  const activeGamesCount = sessions.filter(
    (session) => session.status === "active" || session.status === "closing",
  ).length;

  const tabs: {
    id: HubTab;
    label: string;
    count: string | number;
    icon: typeof CalendarClock;
  }[] = [
    {
      id: "reservations",
      label: "Reservations",
      count:
        reservations.length > activeReservationsCount
          ? `${activeReservationsCount} / ${reservations.length}`
          : activeReservationsCount,
      icon: CalendarClock,
    },
    {
      id: "queue",
      label: "Waiting Queue",
      count: activeQueueCount,
      icon: Clock,
    },
    {
      id: "tables",
      label: "Tables & QR",
      count: occupiedTablesCount,
      icon: LayoutGrid,
    },
    {
      id: "gaming",
      label: "Gaming Sessions",
      count: activeGamesCount,
      icon: Gamepad2,
    },
  ];

  return (
    <div>
      <div
        style={{
          padding: "16px 24px 0",
          maxWidth: "1500px",
          margin: "0 auto",
        }}
      >
        <div
          role="tablist"
          aria-label="Floor and reservation management sections"
          style={{
            display: "flex",
            flexWrap: "wrap",
            gap: "8px",
            padding: "8px",
            background: "#ffffff",
            border: "1px solid #e6e8ec",
            borderRadius: "14px",
          }}
        >
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => setActiveTab(tab.id)}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "8px",
                  padding: "9px 14px",
                  borderRadius: "10px",
                  border: "none",
                  cursor: "pointer",
                  font: "inherit",
                  fontSize: "13px",
                  fontWeight: 600,
                  background: isActive ? "#6b1028" : "transparent",
                  color: isActive ? "#ffffff" : "#444c58",
                }}
              >
                <Icon size={16} />
                <span>{tab.label}</span>
                <span
                  style={{
                    padding: "2px 8px",
                    borderRadius: "999px",
                    fontSize: "11px",
                    background: isActive
                      ? "rgba(255,255,255,0.22)"
                      : "#eff1f5",
                    color: isActive ? "#ffffff" : "#222730",
                  }}
                >
                  {tab.count}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {activeTab === "reservations" && <AdminReservationsPage />}
      {activeTab === "queue" && <AdminQueuePage />}
      {activeTab === "tables" && <AdminTablesPage />}
      {activeTab === "gaming" && <AdminGamingPage />}
    </div>
  );
}
