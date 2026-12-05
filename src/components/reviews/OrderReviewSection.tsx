import { useEffect, useMemo, useState } from "react";
import { CheckCircle2, MessageSquarePlus } from "lucide-react";

import { useAuth } from "../../context/AuthContext";
import { customerAuth } from "../../firebase";
import {
  buildDeterministicReviewId,
  submitVerifiedReview,
  subscribeToCustomerOwnReviews,
} from "../../services/reviewFirestore";
import type { CustomerReview, ReviewScope } from "../../types/Review";
import type { Order } from "../../types/Order";
import { isItemUnavailableOrCancelled } from "../../utils/orderCancellation";
import StarRating from "./StarRating";

interface OrderReviewSectionProps {
  order: Order;
  restaurantName: string;
}

export default function OrderReviewSection({
  order,
  restaurantName,
}: OrderReviewSectionProps) {
  const { continueAsGuest } = useAuth();

  const [ownReviews, setOwnReviews] = useState<CustomerReview[]>([]);
  const [ratings, setRatings] = useState<Record<string, number>>({});
  const [comments, setComments] = useState<Record<string, string>>({});
  const [submittingKey, setSubmittingKey] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const activeUid = customerAuth.currentUser?.uid ?? order.ownerUid ?? "";

  useEffect(() => {
    if (!activeUid) return;

    const unsubscribe = subscribeToCustomerOwnReviews(
      activeUid,
      (items) => {
        setOwnReviews(items.filter((rev) => rev.orderId === order.id));
      },
      (err) => {
        console.warn("[Smart Cafe] Own reviews listener error:", err);
      },
    );

    return () => unsubscribe();
  }, [activeUid, order.id]);

  const reviewsById = useMemo(() => {
    const map = new Map<string, CustomerReview>();
    for (const rev of ownReviews) {
      map.set(rev.id, rev);
    }
    return map;
  }, [ownReviews]);

  // Collect unique non-cancelled menu items ordered so each product can be rated once per order
  const eligibleProducts = useMemo(() => {
    const map = new Map<string, { id: string; name: string }>();

    for (const item of order.items) {
      if (isItemUnavailableOrCancelled(item)) continue;
      if (!map.has(item.menuItemId)) {
        map.set(item.menuItemId, { id: item.menuItemId, name: item.name });
      }
    }

    for (const batch of order.additionalBatches ?? []) {
      if (batch.status === "cancelled") continue;
      for (const item of batch.items) {
        if (isItemUnavailableOrCancelled(item)) continue;
        if (!map.has(item.menuItemId)) {
          map.set(item.menuItemId, { id: item.menuItemId, name: item.name });
        }
      }
    }

    return Array.from(map.values());
  }, [order.items, order.additionalBatches]);

  if (order.status !== "completed") {
    return null;
  }

  async function handleSubmit(
    scope: ReviewScope,
    targetKey: string,
    menuItemId?: string,
    menuItemName?: string,
  ) {
    const selectedRating = ratings[targetKey] ?? 5;
    const commentText = comments[targetKey] ?? "";

    setSubmittingKey(targetKey);
    setErrors((prev) => ({ ...prev, [targetKey]: "" }));

    try {
      const uid = await continueAsGuest();
      const created = await submitVerifiedReview({
        scope,
        orderId: order.id,
        ownerUid: uid,
        menuItemId,
        menuItemName,
        customerName: order.customer.name,
        rating: selectedRating,
        comment: commentText,
      });

      setOwnReviews((prev) => {
        const filtered = prev.filter((item) => item.id !== created.id);
        return [created, ...filtered];
      });
    } catch (error) {
      setErrors((prev) => ({
        ...prev,
        [targetKey]:
          error instanceof Error ? error.message : "Failed to submit review.",
      }));
    } finally {
      setSubmittingKey(null);
    }
  }

  const restaurantReviewId = buildDeterministicReviewId("restaurant", order.id);
  const existingCafeReview = reviewsById.get(restaurantReviewId);

  return (
    <section className="order-details-card">
      <div className="section-heading">
        <div>
          <h2>Rate Your Visit &amp; Dishes</h2>
          <p style={{ margin: "4px 0 0", fontSize: "13px", color: "#5f6773" }}>
            Verified-order feedback helps {restaurantName} improve. Your email
            and phone are never shown publicly.
          </p>
        </div>
        <MessageSquarePlus size={20} color="#6b1028" />
      </div>

      {/* 1. Overall Restaurant Rating */}
      <div
        style={{
          padding: "14px",
          borderRadius: "12px",
          border: "1px solid #e6e8ec",
          background: "#fafafa",
          marginBottom: "14px",
        }}
      >
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            flexWrap: "wrap",
            gap: "10px",
          }}
        >
          <strong>Overall {restaurantName} Experience</strong>
          {existingCafeReview && (
            <span
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "5px",
                fontSize: "12px",
                fontWeight: 700,
                color: "#166534",
              }}
            >
              <CheckCircle2 size={14} /> Review Submitted
            </span>
          )}
        </div>

        {existingCafeReview ? (
          <div style={{ marginTop: "8px", display: "grid", gap: "6px" }}>
            <StarRating value={existingCafeReview.rating} size={17} />
            {existingCafeReview.comment && (
              <p style={{ margin: 0, fontSize: "13px", color: "#374151" }}>
                &ldquo;{existingCafeReview.comment}&rdquo;
              </p>
            )}
            {existingCafeReview.adminReply && (
              <p
                style={{
                  margin: "4px 0 0",
                  padding: "8px 10px",
                  borderRadius: "8px",
                  background: "#fff5f7",
                  fontSize: "12px",
                  color: "#6b1028",
                }}
              >
                <strong>Reply from {restaurantName}:</strong>{" "}
                {existingCafeReview.adminReply}
              </p>
            )}
          </div>
        ) : (
          <div style={{ marginTop: "10px", display: "grid", gap: "10px" }}>
            <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
              <StarRating
                value={ratings.restaurant ?? 5}
                size={20}
                interactive
                onChange={(val) =>
                  setRatings((prev) => ({ ...prev, restaurant: val }))
                }
              />
              <span style={{ fontSize: "12px", color: "#4b5563" }}>
                {ratings.restaurant ?? 5} / 5 stars
              </span>
            </div>

            <textarea
              rows={2}
              value={comments.restaurant ?? ""}
              onChange={(event) =>
                setComments((prev) => ({
                  ...prev,
                  restaurant: event.target.value,
                }))
              }
              placeholder="Share feedback on food quality, service, or ambiance (optional)"
              maxLength={600}
              style={{
                width: "100%",
                padding: "9px 11px",
                borderRadius: "8px",
                border: "1px solid #d1d5db",
                font: "inherit",
                fontSize: "13px",
              }}
            />

            {errors.restaurant && (
              <p style={{ margin: 0, fontSize: "12px", color: "#b42318" }}>
                {errors.restaurant}
              </p>
            )}

            <button
              type="button"
              className="primary-button"
              style={{ width: "fit-content" }}
              disabled={submittingKey === "restaurant"}
              onClick={() => void handleSubmit("restaurant", "restaurant")}
            >
              {submittingKey === "restaurant"
                ? "Submitting..."
                : "Submit Cafe Review"}
            </button>
          </div>
        )}
      </div>

      {/* 2. Individual Product Ratings */}
      {eligibleProducts.length > 0 && (
        <div style={{ display: "grid", gap: "10px" }}>
          <h3 style={{ margin: "4px 0 2px", fontSize: "15px" }}>
            Rate Dishes from This Order
          </h3>

          {eligibleProducts.map((product) => {
            const revId = buildDeterministicReviewId(
              "product",
              order.id,
              product.id,
            );
            const existingProductReview = reviewsById.get(revId);
            const key = `product-${product.id}`;

            return (
              <div
                key={key}
                style={{
                  padding: "12px 14px",
                  borderRadius: "10px",
                  border: "1px solid #e6e8ec",
                  background: "#ffffff",
                  display: "grid",
                  gap: "8px",
                }}
              >
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    gap: "10px",
                    flexWrap: "wrap",
                  }}
                >
                  <strong>{product.name}</strong>
                  {existingProductReview && (
                    <span
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: "4px",
                        fontSize: "12px",
                        fontWeight: 700,
                        color: "#166534",
                      }}
                    >
                      <CheckCircle2 size={14} /> Rated
                    </span>
                  )}
                </div>

                {existingProductReview ? (
                  <div style={{ display: "grid", gap: "4px" }}>
                    <StarRating value={existingProductReview.rating} size={15} />
                    {existingProductReview.comment && (
                      <p style={{ margin: 0, fontSize: "13px", color: "#374151" }}>
                        &ldquo;{existingProductReview.comment}&rdquo;
                      </p>
                    )}
                    {existingProductReview.adminReply && (
                      <p
                        style={{
                          margin: "4px 0 0",
                          padding: "7px 9px",
                          borderRadius: "8px",
                          background: "#fff5f7",
                          fontSize: "12px",
                          color: "#6b1028",
                        }}
                      >
                        <strong>Reply:</strong> {existingProductReview.adminReply}
                      </p>
                    )}
                  </div>
                ) : (
                  <>
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        flexWrap: "wrap",
                        gap: "10px",
                      }}
                    >
                      <StarRating
                        value={ratings[key] ?? 5}
                        size={18}
                        interactive
                        onChange={(val) =>
                          setRatings((prev) => ({ ...prev, [key]: val }))
                        }
                      />

                      <button
                        type="button"
                        className="secondary-button"
                        disabled={submittingKey === key}
                        onClick={() =>
                          void handleSubmit(
                            "product",
                            key,
                            product.id,
                            product.name,
                          )
                        }
                      >
                        {submittingKey === key ? "Saving..." : "Submit Rating"}
                      </button>
                    </div>

                    <input
                      type="text"
                      value={comments[key] ?? ""}
                      onChange={(event) =>
                        setComments((prev) => ({
                          ...prev,
                          [key]: event.target.value,
                        }))
                      }
                      placeholder={`How was ${product.name}? (optional)`}
                      maxLength={400}
                      style={{
                        padding: "8px 10px",
                        borderRadius: "8px",
                        border: "1px solid #d1d5db",
                        font: "inherit",
                        fontSize: "13px",
                      }}
                    />

                    {errors[key] && (
                      <p style={{ margin: 0, fontSize: "12px", color: "#b42318" }}>
                        {errors[key]}
                      </p>
                    )}
                  </>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
