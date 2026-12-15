import { useEffect, useMemo, useState } from "react";
import {
  CheckCircle2,
  ExternalLink,
  Eye,
  EyeOff,
  MessageSquareReply,
  ShieldCheck,
  Star,
} from "lucide-react";

import { useAuth } from "../../context/AuthContext";
import { useSettings } from "../../context/SettingsContext";
import {
  computeReviewStats,
  saveAdminReviewReply,
  subscribeToAllReviews,
  updateGoogleReviewVerification,
  updateReviewModeration,
} from "../../services/reviewFirestore";
import type { CustomerReview, ReviewScope } from "../../types/Review";
import StarRating from "../../components/reviews/StarRating";

type ModerationFilter = "all" | "published" | "hidden";
type ScopeFilter = "all" | ReviewScope;
type GoogleFilter = "all" | "verified" | "pending";

export default function AdminReviewsPage() {
  const { user, role } = useAuth();
  const { settings, updateSettings } = useSettings();

  const [reviews, setReviews] = useState<CustomerReview[]>([]);
  const [scopeFilter, setScopeFilter] = useState<ScopeFilter>("all");
  const [statusFilter, setStatusFilter] = useState<ModerationFilter>("all");
  const [googleFilter, setGoogleFilter] = useState<GoogleFilter>("all");
  const [searchText, setSearchText] = useState("");
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [savingId, setSavingId] = useState<string | null>(null);
  const [googleUrlOverride, setGoogleUrlOverride] = useState<string | null>(null);
  const [googleEnabledOverride, setGoogleEnabledOverride] = useState<boolean | null>(
    null,
  );
  const [savingGoogleSettings, setSavingGoogleSettings] = useState(false);
  const [googleNotice, setGoogleNotice] = useState("");

  const draftGoogleEnabled =
    googleEnabledOverride ?? settings.googleReviewEnabled ?? true;
  const draftGoogleUrl = googleUrlOverride ?? settings.googleReviewUrl ?? "";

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
    const googleVerifiedCount = reviews.filter(
      (r) => r.googleReviewVerified === true,
    ).length;
    const googlePendingCount = reviews.filter(
      (r) => r.googleReviewSubmitted === true && r.googleReviewVerified !== true,
    ).length;

    return {
      restaurant: computeReviewStats(restaurantReviews),
      product: computeReviewStats(productReviews),
      totalCount: reviews.length,
      hiddenCount,
      googleVerifiedCount,
      googlePendingCount,
    };
  }, [reviews]);

  const filteredReviews = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return reviews.filter((rev) => {
      if (scopeFilter !== "all" && rev.scope !== scopeFilter) return false;
      if (statusFilter !== "all" && rev.moderationStatus !== statusFilter) {
        return false;
      }
      if (googleFilter === "verified" && rev.googleReviewVerified !== true) {
        return false;
      }
      if (
        googleFilter === "pending" &&
        !(rev.googleReviewSubmitted === true && rev.googleReviewVerified !== true)
      ) {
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
  }, [reviews, scopeFilter, statusFilter, googleFilter, searchText]);

  async function handleSaveGoogleSettings() {
    setSavingGoogleSettings(true);
    setGoogleNotice("");
    try {
      const ok = await updateSettings({
        googleReviewEnabled: draftGoogleEnabled,
        googleReviewUrl: draftGoogleUrl.trim(),
      });
      if (ok) {
        setGoogleUrlOverride(null);
        setGoogleEnabledOverride(null);
        setGoogleNotice("Google Review settings saved.");
      } else {
        setGoogleNotice("Could not save Google Review settings.");
      }
    } finally {
      setSavingGoogleSettings(false);
    }
  }

  async function handleToggleGoogleVerification(rev: CustomerReview) {
    setSavingId(rev.id);
    try {
      await updateGoogleReviewVerification(
        rev.id,
        rev.googleReviewVerified !== true,
        user?.email ?? "Admin",
      );
    } catch (error) {
      window.alert(
        error instanceof Error
          ? error.message
          : "Unable to update Google Review verification.",
      );
    } finally {
      setSavingId(null);
    }
  }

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
            Google Verified Reviews
          </span>
          <strong style={{ display: "block", margin: "8px 0", fontSize: "24px", color: "#1d4ed8" }}>
            {stats.googleVerifiedCount}
          </strong>
          <small style={{ color: "#67707c" }}>
            {stats.googlePendingCount} awaiting verification
          </small>
        </article>
      </div>

      {/* Admin Google Review Settings */}
      <section
        style={{
          padding: "18px",
          background: "#ffffff",
          border: "1px solid #dbeafe",
          borderRadius: "14px",
          display: "grid",
          gap: "12px",
        }}
      >
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            justifyContent: "space-between",
            alignItems: "center",
            gap: "10px",
          }}
        >
          <div>
            <h2 style={{ margin: 0, fontSize: "16px", color: "#0f172a" }}>
              Google Review Management
            </h2>
            <p style={{ margin: "3px 0 0", fontSize: "12px", color: "#475569" }}>
              Customers see the Google Review option after order completion. Verify
              submitted reviews below to publish them in the public Google Reviews section.
            </p>
          </div>
          <label
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "8px",
              fontSize: "13px",
              fontWeight: 700,
              cursor: "pointer",
            }}
          >
            <input
              type="checkbox"
              checked={draftGoogleEnabled}
              onChange={(e) => setGoogleEnabledOverride(e.target.checked)}
            />
            <span>Enable Google Review Feature</span>
          </label>
        </div>

        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            gap: "10px",
            alignItems: "center",
          }}
        >
          <input
            type="url"
            value={draftGoogleUrl}
            onChange={(e) => setGoogleUrlOverride(e.target.value)}
            placeholder="Paste Google Business / Maps Review Link (e.g., https://g.page/r/.../review)"
            style={{
              flex: "1 1 320px",
              padding: "9px 12px",
              borderRadius: "9px",
              border: "1px solid #cbd5e1",
              font: "inherit",
              fontSize: "13px",
            }}
          />
          <button
            type="button"
            disabled={savingGoogleSettings}
            onClick={() => void handleSaveGoogleSettings()}
            style={{
              padding: "9px 16px",
              borderRadius: "9px",
              border: "none",
              background: "#1d4ed8",
              color: "#ffffff",
              font: "inherit",
              fontSize: "13px",
              fontWeight: 700,
              cursor: "pointer",
            }}
          >
            {savingGoogleSettings ? "Saving..." : "Save Google Review Settings"}
          </button>
          {draftGoogleUrl.trim() && (
            <a
              href={draftGoogleUrl.trim()}
              target="_blank"
              rel="noopener noreferrer"
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "5px",
                fontSize: "12px",
                fontWeight: 700,
                color: "#1d4ed8",
                textDecoration: "none",
              }}
            >
              <ExternalLink size={13} /> Test Link
            </a>
          )}
        </div>

        {googleNotice && (
          <p style={{ margin: 0, fontSize: "12px", fontWeight: 700, color: "#166534" }}>
            {googleNotice}
          </p>
        )}
      </section>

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

          {(
            [
              ["all", "All Google"],
              ["pending", "Pending Google Verify"],
              ["verified", "Google Verified"],
            ] as [GoogleFilter, string][]
          ).map(([val, label]) => (
            <button
              key={val}
              type="button"
              onClick={() => setGoogleFilter(val)}
              style={{
                padding: "7px 12px",
                borderRadius: "9px",
                border:
                  googleFilter === val
                    ? "1px solid #1d4ed8"
                    : "1px solid #d5dbe3",
                background: googleFilter === val ? "#1d4ed8" : "#ffffff",
                color: googleFilter === val ? "#ffffff" : "#1e3a8a",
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
                      {rev.googleReviewVerified && (
                        <span
                          style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: "4px",
                            padding: "2px 8px",
                            borderRadius: "999px",
                            fontSize: "11px",
                            fontWeight: 700,
                            background: "#dbeafe",
                            color: "#1d4ed8",
                          }}
                        >
                          <ShieldCheck size={12} /> Google Verified
                        </span>
                      )}
                      {!rev.googleReviewVerified && rev.googleReviewSubmitted && (
                        <span
                          style={{
                            padding: "2px 8px",
                            borderRadius: "999px",
                            fontSize: "11px",
                            fontWeight: 700,
                            background: "#fef3c7",
                            color: "#92400e",
                          }}
                        >
                          Pending Google Verify
                        </span>
                      )}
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
                      flexWrap: "wrap",
                      gap: "8px",
                    }}
                  >
                    <StarRating value={rev.rating} size={17} />

                    {rev.scope === "restaurant" && (
                      <button
                        type="button"
                        disabled={savingId === rev.id}
                        onClick={() => void handleToggleGoogleVerification(rev)}
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          gap: "5px",
                          padding: "7px 11px",
                          borderRadius: "8px",
                          border: rev.googleReviewVerified
                            ? "1px solid #93c5fd"
                            : "1px solid #1d4ed8",
                          background: rev.googleReviewVerified
                            ? "#eff6ff"
                            : "#1d4ed8",
                          color: rev.googleReviewVerified
                            ? "#1d4ed8"
                            : "#ffffff",
                          font: "inherit",
                          fontSize: "12px",
                          fontWeight: 700,
                          cursor: "pointer",
                        }}
                      >
                        <CheckCircle2 size={14} />
                        {rev.googleReviewVerified
                          ? "Google Verified"
                          : "Verify Google Review"}
                      </button>
                    )}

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
