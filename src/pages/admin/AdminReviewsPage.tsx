import { useEffect, useMemo, useState } from "react";
import { Eye, EyeOff, MessageSquareReply, Star } from "lucide-react";

import { useAuth } from "../../context/AuthContext";
import {
  computeReviewStats,
  saveAdminReviewReply,
  subscribeToAllReviews,
  updateReviewModeration,
} from "../../services/reviewFirestore";
import type { CustomerReview, ReviewScope } from "../../types/Review";
import StarRating from "../../components/reviews/StarRating";

type ModerationFilter = "all" | "published" | "hidden";
type ScopeFilter = "all" | ReviewScope;

export default function AdminReviewsPage() {
  const { user, role } = useAuth();

  const [reviews, setReviews] = useState<CustomerReview[]>([]);
  const [scopeFilter, setScopeFilter] = useState<ScopeFilter>("all");
  const [statusFilter, setStatusFilter] = useState<ModerationFilter>("all");
  const [searchText, setSearchText] = useState("");
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [savingId, setSavingId] = useState<string | null>(null);

  useEffect(() => {
    if (role !== "admin" || !user?.uid || user.uid.startsWith("local-")) {
      return;
    }

    const unsubscribe = subscribeToAllReviews(
      (items) => setReviews(items),
      (err) => {
        console.warn("[Smart Cafe] Admin reviews subscription error:", err);
      },
    );

    return () => unsubscribe();
  }, [role, user?.uid]);

  const stats = useMemo(() => {
    const restaurantReviews = reviews.filter((r) => r.scope === "restaurant");
    const productReviews = reviews.filter((r) => r.scope === "product");
    const hiddenCount = reviews.filter(
      (r) => r.moderationStatus === "hidden",
    ).length;

    return {
      restaurant: computeReviewStats(restaurantReviews),
      product: computeReviewStats(productReviews),
      totalCount: reviews.length,
      hiddenCount,
    };
  }, [reviews]);

  const filteredReviews = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return reviews.filter((rev) => {
      if (scopeFilter !== "all" && rev.scope !== scopeFilter) return false;
      if (statusFilter !== "all" && rev.moderationStatus !== statusFilter) {
        return false;
      }
      if (!q) return true;
      return (
        rev.comment.toLowerCase().includes(q) ||
        rev.reviewerLabel.toLowerCase().includes(q) ||
        (rev.menuItemName ?? "").toLowerCase().includes(q) ||
        rev.orderId.toLowerCase().includes(q)
      );
    });
  }, [reviews, scopeFilter, statusFilter, searchText]);

  async function handleToggleVisibility(rev: CustomerReview) {
    setSavingId(rev.id);
    try {
      const nextStatus =
        rev.moderationStatus === "published" ? "hidden" : "published";
      await updateReviewModeration(rev.id, nextStatus);
    } catch (error) {
      window.alert(
        error instanceof Error ? error.message : "Unable to moderate review.",
      );
    } finally {
      setSavingId(null);
    }
  }

  async function handleSaveReply(rev: CustomerReview) {
    const draft = (replyDrafts[rev.id] ?? rev.adminReply ?? "").trim();
    if (!draft) {
      window.alert("Please enter a reply message before saving.");
      return;
    }
    setSavingId(rev.id);
    try {
      await saveAdminReviewReply(rev.id, draft, user?.email ?? "Admin");
    } catch (error) {
      window.alert(
        error instanceof Error ? error.message : "Unable to save admin reply.",
      );
    } finally {
      setSavingId(null);
    }
  }

  return (
    <section
      style={{
        width: "100%",
        maxWidth: "1380px",
        margin: "0 auto",
        padding: "24px",
        display: "grid",
        gap: "20px",
      }}
    >
      <header>
        <p
          style={{
            margin: "0 0 6px",
            fontSize: "11px",
            fontWeight: 700,
            letterSpacing: "1.4px",
            color: "#6b1028",
          }}
        >
          CUSTOMER FEEDBACK · PHASE 6
        </p>
        <h1 style={{ margin: 0, fontSize: "clamp(22px, 3vw, 30px)" }}>
          Reviews &amp; Ratings Moderation
        </h1>
        <p style={{ margin: "6px 0 0", fontSize: "14px", color: "#5f6773" }}>
          Moderate verified restaurant &amp; product reviews and publish official
          responses. Customer contact fields remain private.
        </p>
      </header>

      {/* Statistics */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))",
          gap: "14px",
        }}
      >
        <article
          style={{
            padding: "18px",
            background: "#ffffff",
            border: "1px solid #e6e8ec",
            borderRadius: "14px",
          }}
        >
          <span style={{ fontSize: "12px", color: "#67707c" }}>
            Cafe Rating Average
          </span>
          <strong style={{ display: "block", margin: "8px 0", fontSize: "24px" }}>
            {stats.restaurant.totalReviews > 0
              ? `${stats.restaurant.averageRating.toFixed(1)} ★`
              : "—"}
          </strong>
          <small style={{ color: "#67707c" }}>
            {stats.restaurant.totalReviews} restaurant reviews
          </small>
        </article>

        <article
          style={{
            padding: "18px",
            background: "#ffffff",
            border: "1px solid #e6e8ec",
            borderRadius: "14px",
          }}
        >
          <span style={{ fontSize: "12px", color: "#67707c" }}>
            Dish Rating Average
          </span>
          <strong style={{ display: "block", margin: "8px 0", fontSize: "24px" }}>
            {stats.product.totalReviews > 0
              ? `${stats.product.averageRating.toFixed(1)} ★`
              : "—"}
          </strong>
          <small style={{ color: "#67707c" }}>
            {stats.product.totalReviews} item reviews
          </small>
        </article>

        <article
          style={{
            padding: "18px",
            background: "#ffffff",
            border: "1px solid #e6e8ec",
            borderRadius: "14px",
          }}
        >
          <span style={{ fontSize: "12px", color: "#67707c" }}>
            Total Verified Reviews
          </span>
          <strong style={{ display: "block", margin: "8px 0", fontSize: "24px" }}>
            {stats.totalCount}
          </strong>
          <small style={{ color: "#67707c" }}>Completed orders only</small>
        </article>

        <article
          style={{
            padding: "18px",
            background: "#ffffff",
            border: "1px solid #e6e8ec",
            borderRadius: "14px",
          }}
        >
          <span style={{ fontSize: "12px", color: "#67707c" }}>
            Hidden / Moderated
          </span>
          <strong style={{ display: "block", margin: "8px 0", fontSize: "24px" }}>
            {stats.hiddenCount}
          </strong>
          <small style={{ color: "#67707c" }}>Excluded from public view</small>
        </article>
      </div>

      {/* Filters */}
      <div
        style={{
          padding: "16px",
          background: "#ffffff",
          border: "1px solid #e6e8ec",
          borderRadius: "14px",
          display: "flex",
          flexWrap: "wrap",
          gap: "10px",
          alignItems: "center",
          justifyContent: "space-between",
        }}
      >
        <div style={{ display: "flex", flexWrap: "wrap", gap: "8px" }}>
          {(
            [
              ["all", "All Scopes"],
              ["restaurant", "Restaurant"],
              ["product", "Products"],
            ] as [ScopeFilter, string][]
          ).map(([val, label]) => (
            <button
              key={val}
              type="button"
              onClick={() => setScopeFilter(val)}
              style={{
                padding: "7px 12px",
                borderRadius: "9px",
                border:
                  scopeFilter === val
                    ? "1px solid #6b1028"
                    : "1px solid #d5dbe3",
                background: scopeFilter === val ? "#6b1028" : "#ffffff",
                color: scopeFilter === val ? "#ffffff" : "#222730",
                font: "inherit",
                fontSize: "12px",
                fontWeight: 600,
                cursor: "pointer",
              }}
            >
              {label}
            </button>
          ))}

          {(
            [
              ["all", "All Visibility"],
              ["published", "Published"],
              ["hidden", "Hidden"],
            ] as [ModerationFilter, string][]
          ).map(([val, label]) => (
            <button
              key={val}
              type="button"
              onClick={() => setStatusFilter(val)}
              style={{
                padding: "7px 12px",
                borderRadius: "9px",
                border:
                  statusFilter === val
                    ? "1px solid #1f2937"
                    : "1px solid #d5dbe3",
                background: statusFilter === val ? "#1f2937" : "#ffffff",
                color: statusFilter === val ? "#ffffff" : "#222730",
                font: "inherit",
                fontSize: "12px",
                fontWeight: 600,
                cursor: "pointer",
              }}
            >
              {label}
            </button>
          ))}
        </div>

        <input
          type="search"
          value={searchText}
          onChange={(event) => setSearchText(event.target.value)}
          placeholder="Search product, comment, order ID..."
          style={{
            flex: "1 1 240px",
            maxWidth: "340px",
            padding: "8px 12px",
            borderRadius: "9px",
            border: "1px solid #d5dbe3",
            font: "inherit",
            fontSize: "13px",
          }}
        />
      </div>

      {/* Review List */}
      {filteredReviews.length === 0 ? (
        <div
          style={{
            padding: "40px 20px",
            background: "#ffffff",
            border: "1px dashed #d5dbe3",
            borderRadius: "14px",
            textAlign: "center",
            color: "#67707c",
          }}
        >
          <Star size={26} style={{ marginBottom: "8px" }} />
          <p style={{ margin: 0 }}>
            No matching reviews found yet. Verified customer reviews from
            completed orders will appear here.
          </p>
        </div>
      ) : (
        <div style={{ display: "grid", gap: "12px" }}>
          {filteredReviews.map((rev) => {
            const isHidden = rev.moderationStatus === "hidden";
            const draftValue = replyDrafts[rev.id] ?? rev.adminReply ?? "";

            return (
              <article
                key={rev.id}
                style={{
                  padding: "18px",
                  background: isHidden ? "#f9fafb" : "#ffffff",
                  border: isHidden
                    ? "1px dashed #cbd5e1"
                    : "1px solid #e6e8ec",
                  borderRadius: "14px",
                  display: "grid",
                  gap: "12px",
                }}
              >
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "flex-start",
                    flexWrap: "wrap",
                    gap: "10px",
                  }}
                >
                  <div>
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: "8px",
                        flexWrap: "wrap",
                      }}
                    >
                      <strong>{rev.reviewerLabel}</strong>
                      <span
                        style={{
                          padding: "2px 8px",
                          borderRadius: "999px",
                          fontSize: "11px",
                          fontWeight: 700,
                          background:
                            rev.scope === "restaurant" ? "#fce7f3" : "#e0f2fe",
                          color:
                            rev.scope === "restaurant" ? "#9d174d" : "#075985",
                        }}
                      >
                        {rev.scope === "restaurant"
                          ? "Restaurant Review"
                          : rev.menuItemName || "Product Review"}
                      </span>
                      <span
                        style={{
                          padding: "2px 8px",
                          borderRadius: "999px",
                          fontSize: "11px",
                          fontWeight: 700,
                          background: isHidden ? "#fee2e2" : "#dcfce7",
                          color: isHidden ? "#991b1b" : "#166534",
                        }}
                      >
                        {isHidden ? "Hidden" : "Published"}
                      </span>
                    </div>

                    <p
                      style={{
                        margin: "4px 0 0",
                        fontSize: "12px",
                        color: "#5f6773",
                      }}
                    >
                      Verified Order: <code>{rev.orderId}</code> •{" "}
                      {new Date(rev.createdAt).toLocaleString("en-IN", {
                        day: "2-digit",
                        month: "short",
                        year: "numeric",
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </p>
                  </div>

                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: "10px",
                    }}
                  >
                    <StarRating value={rev.rating} size={17} />

                    <button
                      type="button"
                      disabled={savingId === rev.id}
                      onClick={() => void handleToggleVisibility(rev)}
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: "6px",
                        padding: "7px 11px",
                        borderRadius: "8px",
                        border: "1px solid #d5dbe3",
                        background: "#ffffff",
                        color: "#1f2937",
                        font: "inherit",
                        fontSize: "12px",
                        fontWeight: 600,
                        cursor: "pointer",
                      }}
                    >
                      {isHidden ? <Eye size={14} /> : <EyeOff size={14} />}
                      {isHidden ? "Publish" : "Hide"}
                    </button>
                  </div>
                </div>

                {rev.comment && (
                  <p
                    style={{
                      margin: 0,
                      fontSize: "14px",
                      color: "#1f2937",
                      lineHeight: 1.5,
                    }}
                  >
                    &ldquo;{rev.comment}&rdquo;
                  </p>
                )}

                <div
                  style={{
                    display: "flex",
                    gap: "8px",
                    flexWrap: "wrap",
                    alignItems: "center",
                    paddingTop: "8px",
                    borderTop: "1px solid #eef0f4",
                  }}
                >
                  <MessageSquareReply size={16} color="#6b1028" />
                  <input
                    type="text"
                    value={draftValue}
                    onChange={(event) =>
                      setReplyDrafts((prev) => ({
                        ...prev,
                        [rev.id]: event.target.value,
                      }))
                    }
                    placeholder="Write official Admin response..."
                    maxLength={500}
                    style={{
                      flex: "1 1 260px",
                      padding: "8px 10px",
                      borderRadius: "8px",
                      border: "1px solid #d5dbe3",
                      font: "inherit",
                      fontSize: "13px",
                    }}
                  />
                  <button
                    type="button"
                    disabled={savingId === rev.id}
                    onClick={() => void handleSaveReply(rev)}
                    style={{
                      padding: "8px 14px",
                      borderRadius: "8px",
                      border: "none",
                      background: "#6b1028",
                      color: "#ffffff",
                      font: "inherit",
                      fontSize: "12px",
                      fontWeight: 700,
                      cursor: "pointer",
                    }}
                  >
                    {rev.adminReply ? "Update Reply" : "Publish Reply"}
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
