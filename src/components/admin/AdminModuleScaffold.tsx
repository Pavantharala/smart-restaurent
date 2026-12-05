import type { ReactNode } from "react";
import { Link } from "react-router-dom";

interface StatPreview {
  label: string;
  value: string | number;
  hint: string;
}

interface AdminModuleScaffoldProps {
  eyebrow: string;
  title: string;
  subtitle: string;
  phaseLabel: string;
  description: string;
  plannedCapabilities: string[];
  liveStats?: StatPreview[];
  primaryAction?: { label: string; to: string };
  secondaryAction?: { label: string; to: string };
  children?: ReactNode;
}

export default function AdminModuleScaffold({
  eyebrow,
  title,
  subtitle,
  phaseLabel,
  description,
  plannedCapabilities,
  liveStats = [],
  primaryAction,
  secondaryAction,
  children,
}: AdminModuleScaffoldProps) {
  return (
    <section
      style={{
        width: "100%",
        maxWidth: "1360px",
        margin: "0 auto",
        padding: "24px",
      }}
    >
      <header
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "flex-start",
          flexWrap: "wrap",
          gap: "16px",
          marginBottom: "22px",
        }}
      >
        <div>
          <p
            style={{
              margin: "0 0 6px",
              fontSize: "11px",
              fontWeight: 700,
              letterSpacing: "1.4px",
              textTransform: "uppercase",
              color: "#6b1028",
            }}
          >
            {eyebrow}
          </p>
          <h1 style={{ margin: 0, fontSize: "clamp(22px, 3.2vw, 30px)" }}>
            {title}
          </h1>
          <p style={{ margin: "6px 0 0", fontSize: "14px", color: "#5f6773" }}>
            {subtitle}
          </p>
        </div>

        <div style={{ display: "flex", gap: "10px", flexWrap: "wrap" }}>
          <span
            style={{
              padding: "8px 14px",
              borderRadius: "999px",
              background: "#f3e8eb",
              color: "#6b1028",
              fontSize: "12px",
              fontWeight: 700,
              border: "1px solid #e6ccd3",
            }}
          >
            {phaseLabel}
          </span>
        </div>
      </header>

      {liveStats.length > 0 && (
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))",
            gap: "14px",
            marginBottom: "22px",
          }}
        >
          {liveStats.map((stat) => (
            <article
              key={stat.label}
              style={{
                padding: "18px",
                background: "#ffffff",
                border: "1px solid #e6e8ec",
                borderRadius: "14px",
              }}
            >
              <p style={{ margin: 0, fontSize: "12px", color: "#68707c" }}>
                {stat.label}
              </p>
              <strong
                style={{
                  display: "block",
                  margin: "8px 0 6px",
                  fontSize: "24px",
                }}
              >
                {stat.value}
              </strong>
              <span style={{ fontSize: "12px", color: "#767f8c" }}>
                {stat.hint}
              </span>
            </article>
          ))}
        </div>
      )}

      <div
        style={{
          padding: "22px",
          background: "#ffffff",
          border: "1px solid #e6e8ec",
          borderRadius: "16px",
        }}
      >
        <p style={{ margin: "0 0 14px", fontSize: "14px", lineHeight: 1.6 }}>
          {description}
        </p>

        <ul
          style={{
            margin: "0 0 18px",
            paddingLeft: "20px",
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))",
            gap: "8px 20px",
            color: "#3f4651",
            fontSize: "13px",
          }}
        >
          {plannedCapabilities.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>

        {(primaryAction || secondaryAction) && (
          <div style={{ display: "flex", gap: "10px", flexWrap: "wrap" }}>
            {primaryAction && (
              <Link
                to={primaryAction.to}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  padding: "10px 16px",
                  borderRadius: "10px",
                  background: "#6b1028",
                  color: "#ffffff",
                  textDecoration: "none",
                  fontSize: "13px",
                  fontWeight: 600,
                }}
              >
                {primaryAction.label}
              </Link>
            )}
            {secondaryAction && (
              <Link
                to={secondaryAction.to}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  padding: "10px 16px",
                  borderRadius: "10px",
                  background: "#ffffff",
                  border: "1px solid #d5dbe3",
                  color: "#222730",
                  textDecoration: "none",
                  fontSize: "13px",
                  fontWeight: 600,
                }}
              >
                {secondaryAction.label}
              </Link>
            )}
          </div>
        )}
      </div>

      {children}
    </section>
  );
}
