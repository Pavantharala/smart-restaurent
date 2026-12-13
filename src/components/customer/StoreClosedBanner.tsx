import { Clock3 } from "lucide-react";
import type { StoreAvailabilityStatus } from "../../utils/storeHours";

interface StoreClosedBannerProps {
  restaurantName: string;
  status: StoreAvailabilityStatus;
  roomServiceName?: string;
}

export default function StoreClosedBanner({
  restaurantName,
  status,
  roomServiceName,
}: StoreClosedBannerProps) {
  if (status.isOpen) return null;

  return (
    <section
      role="alert"
      style={{
        margin: "16px auto",
        maxWidth: "760px",
        padding: "24px",
        borderRadius: "16px",
        background: "linear-gradient(135deg, #fff1f2 0%, #fff7ed 100%)",
        border: "1.5px solid #fda4af",
        color: "#881337",
        display: "grid",
        gap: "10px",
        textAlign: "center",
        boxShadow: "0 10px 28px rgba(136, 19, 55, 0.08)",
      }}
    >
      <div
        style={{
          width: "52px",
          height: "52px",
          margin: "0 auto",
          borderRadius: "999px",
          background: "#ffe4e6",
          color: "#be123c",
          display: "grid",
          placeItems: "center",
        }}
      >
        <Clock3 size={26} />
      </div>

      <h2 style={{ margin: 0, fontSize: "1.32rem", fontWeight: 800 }}>
        Sorry, currently {restaurantName} is closed
      </h2>

      {roomServiceName && (
        <div
          style={{
            display: "inline-block",
            margin: "0 auto",
            padding: "4px 12px",
            borderRadius: "999px",
            background: "#ffffff",
            border: "1px solid #fecdd3",
            fontSize: "0.84rem",
            fontWeight: 700,
            color: "#9f1239",
          }}
        >
          Room QR Scanned: {roomServiceName}
        </div>
      )}

      <p style={{ margin: 0, fontSize: "0.96rem", lineHeight: 1.5, color: "#4c0519" }}>
        {status.message}
      </p>

      <div style={{ fontSize: "0.86rem", fontWeight: 700, color: "#9f1239" }}>
        Kitchen &amp; Room Service Hours: {status.openingTimeLabel} –{" "}
        {status.closingTimeLabel}
      </div>
    </section>
  );
}
