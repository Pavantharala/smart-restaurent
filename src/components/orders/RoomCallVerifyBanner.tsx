import { useState } from "react";
import {
  BedDouble,
  Bike,
  CheckCircle2,
  PackageCheck,
  PhoneCall,
  XCircle,
} from "lucide-react";

import type { Order } from "../../types/Order";
import { useOrder } from "../../context/OrderContext";

interface RoomCallVerifyBannerProps {
  order: Order;
  compact?: boolean;
}

export default function RoomCallVerifyBanner({
  order,
  compact = false,
}: RoomCallVerifyBannerProps) {
  const { verifyRoomServiceCall, dispatchRoomServiceOrder } = useOrder();
  const [busyAction, setBusyAction] = useState<
    "approve" | "reject" | "dispatch" | "deliver" | null
  >(null);
  const [runnerInput, setRunnerInput] = useState(order.roomRunnerName || "");

  if (order.type !== "room-service") {
    return null;
  }

  if (order.status === "cancelled" || order.status === "completed") {
    if (order.roomDeliveryStatus === "delivered") {
      return (
        <div
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: "6px",
            padding: "5px 10px",
            borderRadius: "999px",
            background: "#dcfce7",
            color: "#166534",
            fontSize: "0.78rem",
            fontWeight: 700,
            marginTop: "6px",
          }}
        >
          <PackageCheck size={14} />
          Delivered to {order.roomServiceName || "Room"}
          {order.roomRunnerName ? ` by ${order.roomRunnerName}` : ""}
        </div>
      );
    }
    return null;
  }

  if (order.roomCallVerified) {
    const isDispatched = order.roomDeliveryStatus === "dispatched";
    const isDelivered = order.roomDeliveryStatus === "delivered";

    const handleDispatch = async (markDelivered: boolean) => {
      setBusyAction(markDelivered ? "deliver" : "dispatch");
      try {
        await dispatchRoomServiceOrder(
          order.id,
          runnerInput,
          markDelivered,
        );
      } finally {
        setBusyAction(null);
      }
    };

    return (
      <div
        style={{
          marginTop: "8px",
          padding: compact ? "8px 10px" : "10px 14px",
          borderRadius: "10px",
          border: isDelivered
            ? "1px solid #86efac"
            : isDispatched
              ? "1px solid #7dd3fc"
              : "1px solid #bbf7d0",
          background: isDelivered
            ? "#f0fdf4"
            : isDispatched
              ? "#f0f9ff"
              : "#f0fdf4",
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "8px",
        }}
      >
        <div style={{ display: "inline-flex", alignItems: "center", gap: "6px", fontSize: "0.8rem", fontWeight: 700, color: isDispatched ? "#0369a1" : "#166534" }}>
          {isDelivered ? (
            <>
              <PackageCheck size={15} />
              Delivered to {order.roomServiceName || "Room"} ({order.roomRunnerName || "Runner"})
            </>
          ) : isDispatched ? (
            <>
              <Bike size={15} />
              Out for Room Delivery · {order.roomServiceName || "Room"} ({order.roomRunnerName || "Runner"})
            </>
          ) : (
            <>
              <CheckCircle2 size={15} />
              Call Verified · {order.roomServiceName || "Partner Room"}
            </>
          )}
        </div>

        {!isDelivered && (
          <div style={{ display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap" }}>
            {!isDispatched && (
              <input
                type="text"
                placeholder="Runner name (optional)"
                value={runnerInput}
                onChange={(e) => setRunnerInput(e.target.value)}
                style={{
                  padding: "5px 9px",
                  borderRadius: "7px",
                  border: "1px solid #cbd5e1",
                  fontSize: "0.78rem",
                  width: "145px",
                }}
              />
            )}
            {!isDispatched ? (
              <button
                type="button"
                disabled={busyAction !== null}
                onClick={() => void handleDispatch(false)}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "5px",
                  padding: "6px 10px",
                  borderRadius: "8px",
                  border: "none",
                  background: "#0284c7",
                  color: "#ffffff",
                  fontSize: "0.78rem",
                  fontWeight: 700,
                  cursor: busyAction ? "wait" : "pointer",
                }}
              >
                <Bike size={13} />
                {busyAction === "dispatch" ? "Dispatching..." : "Out for Room Delivery"}
              </button>
            ) : (
              <button
                type="button"
                disabled={busyAction !== null}
                onClick={() => void handleDispatch(true)}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "5px",
                  padding: "6px 10px",
                  borderRadius: "8px",
                  border: "none",
                  background: "#15803d",
                  color: "#ffffff",
                  fontSize: "0.78rem",
                  fontWeight: 700,
                  cursor: busyAction ? "wait" : "pointer",
                }}
              >
                <PackageCheck size={13} />
                {busyAction === "deliver" ? "Saving..." : "Mark Room Delivered"}
              </button>
            )}
          </div>
        )}
      </div>
    );
  }

  const handleDecision = async (approved: boolean) => {
    setBusyAction(approved ? "approve" : "reject");
    try {
      await verifyRoomServiceCall(order.id, approved);
    } finally {
      setBusyAction(null);
    }
  };

  const phoneNumber = order.customer?.phone?.trim();

  return (
    <div
      style={{
        marginTop: compact ? "8px" : "12px",
        padding: compact ? "10px 12px" : "14px 16px",
        borderRadius: "12px",
        border: "1px solid #818cf8",
        background: "#eef2ff",
        color: "#1e1b4b",
        display: "flex",
        flexWrap: "wrap",
        alignItems: "center",
        justifyContent: "space-between",
        gap: "10px",
      }}
    >
      <div style={{ display: "grid", gap: "3px" }}>
        <strong
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: "6px",
            fontSize: "0.9rem",
          }}
        >
          <BedDouble size={16} />
          Call Verification Required · {order.roomServiceName || "Partner Lodge"}
        </strong>
        <span style={{ fontSize: "0.82rem", color: "#312e81" }}>
          Guest: <strong>{order.customer?.name || "Room Guest"}</strong>
          {phoneNumber ? ` · Phone: ${phoneNumber}` : " · No phone number provided"}
        </span>
      </div>

      <div style={{ display: "flex", flexWrap: "wrap", gap: "8px", alignItems: "center" }}>
        {phoneNumber && (
          <a
            href={`tel:${phoneNumber}`}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "5px",
              padding: "7px 12px",
              borderRadius: "8px",
              background: "#ffffff",
              border: "1px solid #6366f1",
              color: "#4338ca",
              fontWeight: 700,
              fontSize: "0.82rem",
              textDecoration: "none",
            }}
          >
            <PhoneCall size={14} />
            Call Guest
          </a>
        )}

        <button
          type="button"
          disabled={busyAction !== null}
          onClick={() => void handleDecision(true)}
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: "5px",
            padding: "7px 12px",
            borderRadius: "8px",
            border: "none",
            background: "#15803d",
            color: "#ffffff",
            fontWeight: 700,
            fontSize: "0.82rem",
            cursor: busyAction ? "wait" : "pointer",
          }}
        >
          <CheckCircle2 size={14} />
          {busyAction === "approve" ? "Confirming..." : "Verify & Confirm to Kitchen"}
        </button>

        <button
          type="button"
          disabled={busyAction !== null}
          onClick={() => void handleDecision(false)}
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: "5px",
            padding: "7px 12px",
            borderRadius: "8px",
            border: "1px solid #fecaca",
            background: "#fef2f2",
            color: "#b91c1c",
            fontWeight: 700,
            fontSize: "0.82rem",
            cursor: busyAction ? "wait" : "pointer",
          }}
        >
          <XCircle size={14} />
          {busyAction === "reject" ? "Rejecting..." : "Reject"}
        </button>
      </div>
    </div>
  );
}
