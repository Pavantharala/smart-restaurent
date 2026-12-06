import { useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import {
  Check,
  Copy,
  ExternalLink,
  Printer,
  ShoppingBag,
} from "lucide-react";

import { buildTakeawayQrUrl } from "../../utils/takeawayQrSession";

interface TakeawayQrCardProps {
  restaurantName?: string;
  onPrint?: () => void;
  printHidden?: boolean;
}

/**
 * Displays the counter Takeaway QR standee card for Admin and Staff panels,
 * with copy-link, preview, and print actions matching the Table QR workflow.
 */
export default function TakeawayQrCard({
  restaurantName = "Smart Cafe",
  onPrint,
  printHidden = false,
}: TakeawayQrCardProps) {
  const [copied, setCopied] = useState(false);
  const takeawayUrl = buildTakeawayQrUrl();

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(takeawayUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  return (
    <article
      className={`takeaway-qr-standee-card${printHidden ? " print-hidden" : ""}`}
      style={{
        display: "flex",
        flexWrap: "wrap",
        alignItems: "center",
        justifyContent: "space-between",
        gap: "18px",
        padding: "18px",
        borderRadius: "14px",
        border: "1px solid #f59e0b",
        background: "linear-gradient(135deg, #fffbeb 0%, #fef3c7 100%)",
        color: "#451a03",
      }}
    >
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          gap: "16px",
          flex: "1 1 320px",
          minWidth: 0,
        }}
      >
        <div
          style={{
            padding: "10px",
            borderRadius: "12px",
            background: "#ffffff",
            border: "1px solid #e7e5e4",
            display: "inline-flex",
            flexShrink: 0,
          }}
        >
          <QRCodeSVG
            value={takeawayUrl}
            size={150}
            level="H"
            includeMargin
            title={`${restaurantName} Takeaway QR Code`}
          />
        </div>

        <div style={{ minWidth: 0, flex: "1 1 220px", display: "grid", gap: "6px" }}>
          <span
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "6px",
              width: "fit-content",
              padding: "3px 10px",
              borderRadius: "999px",
              background: "#92400e",
              color: "#ffffff",
              fontSize: "11px",
              fontWeight: 700,
              letterSpacing: "0.5px",
            }}
          >
            <ShoppingBag size={12} />
            TAKEAWAY COUNTER QR
          </span>

          <h3 style={{ margin: 0, fontSize: "18px", color: "#451a03" }}>
            {restaurantName} — Self-Pickup Takeaway QR
          </h3>

          <p style={{ margin: 0, fontSize: "13px", color: "#78350f", lineHeight: 1.5 }}>
            Place this QR code at the takeaway counter or entrance standee.
            Customers scan it to browse the menu and check out directly in{" "}
            <strong>Takeaway</strong> mode (like table QR ordering).
          </p>

          <small
            style={{
              fontSize: "12px",
              color: "#92400e",
              wordBreak: "break-all",
              fontFamily: "monospace",
            }}
          >
            {takeawayUrl}
          </small>
        </div>
      </div>

      <div
        className="takeaway-qr-actions"
        style={{
          display: "flex",
          flexWrap: "wrap",
          gap: "8px",
          alignItems: "center",
        }}
      >
        <button
          type="button"
          onClick={() => void handleCopy()}
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: "6px",
            padding: "9px 14px",
            borderRadius: "9px",
            border: "1px solid #92400e",
            background: "#ffffff",
            color: "#78350f",
            fontWeight: 700,
            fontSize: "13px",
            cursor: "pointer",
          }}
        >
          {copied ? <Check size={15} /> : <Copy size={15} />}
          {copied ? "Copied Link" : "Copy QR Link"}
        </button>

        <a
          href="/menu?takeaway=qr"
          target="_blank"
          rel="noopener noreferrer"
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: "6px",
            padding: "9px 14px",
            borderRadius: "9px",
            border: "1px solid #b45309",
            background: "rgba(255, 255, 255, 0.72)",
            color: "#78350f",
            fontWeight: 700,
            fontSize: "13px",
            textDecoration: "none",
          }}
        >
          <ExternalLink size={15} />
          Preview Customer Flow
        </a>

        {onPrint && (
          <button
            type="button"
            onClick={onPrint}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "6px",
              padding: "9px 14px",
              borderRadius: "9px",
              border: "none",
              background: "#7c2d12",
              color: "#ffffff",
              fontWeight: 700,
              fontSize: "13px",
              cursor: "pointer",
            }}
          >
            <Printer size={15} />
            Print Takeaway QR
          </button>
        )}
      </div>
    </article>
  );
}
