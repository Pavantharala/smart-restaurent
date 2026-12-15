import { useEffect, useMemo, useState } from "react";
import { ExternalLink, ShieldCheck } from "lucide-react";

import {
  computeReviewStats,
  subscribeToPublishedReviews,
} from "../../services/reviewFirestore";
import type { CustomerReview, ReviewScope } from "../../types/Review";
import StarRating from "./StarRating";

interface ProductReviewsSectionProps {
  scope: ReviewScope;
  menuItemId?: string;
  title: string;
  subtitle?: string;
  limitCount?: number;
  googleVerifiedOnly?: boolean;
  googleReviewUrl?: string;
}

export default function ProductReviewsSection({
  scope,
  menuItemId,
  title,
  subtitle,
  limitCount = 6,
  googleVerifiedOnly = false,
  googleReviewUrl = "",
}: ProductReviewsSectionProps) {
  const [reviews, setReviews] = useState<CustomerReview[]>([]);

  useEffect(() => {
    const unsubscribe = subscribeToPublishedReviews(
      (items) => setReviews(items),
      (error) => {
        console.warn("[Smart Cafe] Published reviews subscription:", error);
      },
    );
    return () => unsubscribe();
  }, []);

  const scopedReviews = useMemo(() => {
    return reviews.filter((rev) => {
      if (rev.scope !== scope) return false;
      if (scope === "product") {
        return rev.menuItemId === menuItemId;
      }
      if (googleVerifiedOnly && rev.googleReviewVerified !== true) {
        return false;
      }
      return true;
    });
  }, [reviews, scope, menuItemId, googleVerifiedOnly]);

  const stats = useMemo(
    () => computeReviewStats(scopedReviews),
    [scopedReviews],
  );

  const displayed = scopedReviews.slice(0, limitCount);

  return (
    <section
      aria-label={title}
      style={{
        maxWidth: "1200px",
        margin: "32px auto",
        padding: "22px",
        background: "#ffffff",
        border: "1px solid #e6e8ec",
        borderRadius: "18px",
      }}
    >
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          flexWrap: "wrap",
          gap: "12px",
          marginBottom: "16px",
        }}
      >
        <div>
          <h2 style={{ margin: 0, fontSize: "22px", color: "#1d232b" }}>
            {title}
          </h2>
          {subtitle && (
            <p style={{ margin: "4px 0 0", fontSize: "13px", color: "#5f6773" }}>
              {subtitle}
            </p>
          )}
        </div>

        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "10px" }}>
          <div
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "10px",
              padding: "8px 14px",
              borderRadius: "12px",
              background: "#fffbeb",
              border: "1px solid #fde68a",
            }}
          >
            <StarRating value={stats.averageRating} size={17} />
            <strong style={{ fontSize: "15px", color: "#92400e" }}>
              {stats.totalReviews > 0 ? stats.averageRating.toFixed(1) : "New"}
            </strong>
            <span style={{ fontSize: "12px", color: "#78350f" }}>
              ({stats.totalReviews} {googleVerifiedOnly ? "Google" : ""} verified{" "}
              {stats.totalReviews === 1 ? "review" : "reviews"})
            </span>
          </div>

          {googleVerifiedOnly && googleReviewUrl.trim() && (
            <a
              href={googleReviewUrl.trim()}
              target="_blank"
              rel="noopener noreferrer"
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "6px",
                padding: "8px 13px",
                borderRadius: "10px",
                border: "1px solid #cbd5e1",
                background: "#f8fafc",
                color: "#0f172a",
                fontSize: "12px",
                fontWeight: 700,
                textDecoration: "none",
              }}
            >
              <ExternalLink size={13} /> Write Google Review
            </a>
          )}
        </div>
      </div>

      {displayed.length === 0 ? (
        <p style={{ margin: 0, fontSize: "13px", color: "#6b7280" }}>
          {googleVerifiedOnly
            ? "No Admin-verified Google reviews published yet. Submit a review after completing your order!"
            : "No verified reviews yet. Complete an order to leave the first rating!"}
        </p>
      ) : (
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(250px, 1fr))",
            gap: "12px",
          }}
        >
          {displayed.map((rev) => (
            <article
              key={rev.id}
              style={{
                padding: "14px",
                borderRadius: "12px",
                border: "1px solid #eef0f4",
                background: "#f9fafc",
                display: "grid",
                gap: "8px",
              }}
            >
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  gap: "8px",
                }}
              >
                <strong style={{ fontSize: "13px", color: "#1f2937" }}>
                  {rev.reviewerLabel}
                </strong>
                <span
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "4px",
                    fontSize: "11px",
                    color: rev.googleReviewVerified ? "#1d4ed8" : "#166534",
                    fontWeight: 700,
                  }}
                >
                  <ShieldCheck size={13} />{" "}
                  {rev.googleReviewVerified ? "Google Verified" : "Verified"}
                </span>
              </div>

              <StarRating value={rev.rating} size={15} />

              {rev.comment ? (
                <p
                  style={{
                    margin: 0,
                    fontSize: "13px",
                    color: "#374151",
                    lineHeight: 1.5,
                  }}
                >
                  &ldquo;{rev.comment}&rdquo;
                </p>
              ) : (
                <p
                  style={{
                    margin: 0,
                    fontSize: "12px",
                    color: "#6b7280",
                    fontStyle: "italic",
                  }}
                >
                  Rated {rev.rating} out of 5 stars.
                </p>
              )}

              {rev.adminReply && (
                <div
                  style={{
                    padding: "8px 10px",
                    borderRadius: "8px",
                    background: "#fff5f7",
                    border: "1px solid #f4d3dc",
                    fontSize: "12px",
                    color: "#6b1028",
                  }}
                >
                  <strong>Cafe Reply:</strong> {rev.adminReply}
                </div>
              )}
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
