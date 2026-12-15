import {
  collection,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  updateDoc,
  where,
  type Firestore,
  type Unsubscribe,
} from "firebase/firestore";

import { customerDb, db } from "../firebase";
import type {
  CustomerReview,
  ReviewModerationStatus,
  ReviewSummaryStats,
  SubmitReviewInput,
} from "../types/Review";

const REVIEWS_COLLECTION = "reviews";

export function buildDeterministicReviewId(
  scope: "restaurant" | "product",
  orderId: string,
  menuItemId?: string,
): string {
  if (scope === "restaurant") {
    return `REV-CAFE-${orderId}`;
  }
  return `REV-ITEM-${orderId}__${menuItemId ?? ""}`;
}

export function formatSafeReviewerLabel(rawName?: string): string {
  const cleaned = (rawName ?? "").trim();
  if (!cleaned || /^guest$/i.test(cleaned) || /dine-in|waiting lounge/i.test(cleaned)) {
    return "Verified Diner";
  }

  // Strip emails or phone digits so personal info never leaks publicly
  if (cleaned.includes("@") || /\d{5,}/.test(cleaned)) {
    return "Verified Diner";
  }

  const parts = cleaned.split(/\s+/).filter(Boolean);
  if (parts.length === 1) {
    return parts[0].slice(0, 20);
  }
  return `${parts[0].slice(0, 16)} ${parts[1][0].toUpperCase()}.`;
}

export function computeReviewStats(
  reviews: CustomerReview[],
): ReviewSummaryStats {
  const breakdown: Record<1 | 2 | 3 | 4 | 5, number> = {
    1: 0,
    2: 0,
    3: 0,
    4: 0,
    5: 0,
  };

  let sum = 0;
  for (const review of reviews) {
    const r = Math.min(5, Math.max(1, Math.round(review.rating))) as
      | 1
      | 2
      | 3
      | 4
      | 5;
    breakdown[r] += 1;
    sum += r;
  }

  const totalReviews = reviews.length;
  const averageRating =
    totalReviews > 0 ? Math.round((sum / totalReviews) * 10) / 10 : 0;

  return {
    averageRating,
    totalReviews,
    breakdown,
  };
}

export async function submitVerifiedReview(
  input: SubmitReviewInput,
  firestore: Firestore = customerDb,
): Promise<CustomerReview> {
  const rating = Math.round(Number(input.rating));
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
    throw new Error("Please select a star rating between 1 and 5.");
  }

  const comment = input.comment.trim();
  if (comment.length > 600) {
    throw new Error("Review comment cannot exceed 600 characters.");
  }

  if (input.scope === "product" && !input.menuItemId?.trim()) {
    throw new Error("Menu item ID is required for a product review.");
  }

  const reviewId = buildDeterministicReviewId(
    input.scope,
    input.orderId,
    input.menuItemId,
  );
  const reviewRef = doc(firestore, REVIEWS_COLLECTION, reviewId);
  const now = new Date().toISOString();

  const reviewDoc: CustomerReview = {
    id: reviewId,
    scope: input.scope,
    orderId: input.orderId,
    ownerUid: input.ownerUid,
    ...(input.scope === "product" && input.menuItemId
      ? {
          menuItemId: input.menuItemId,
          menuItemName: input.menuItemName || "Menu Item",
        }
      : {}),
    reviewerLabel: formatSafeReviewerLabel(input.customerName),
    rating,
    comment,
    verifiedPurchase: true,
    moderationStatus: "published",
    ...(input.scope === "restaurant" && input.googleReviewSubmitted
      ? { googleReviewSubmitted: true }
      : {}),
    createdAt: now,
    updatedAt: now,
  };

  await runTransaction(firestore, async (transaction) => {
    const existing = await transaction.get(reviewRef);
    if (existing.exists()) {
      throw new Error(
        input.scope === "restaurant"
          ? "You have already reviewed this order."
          : "You have already reviewed this item for this order.",
      );
    }

    transaction.set(reviewRef, reviewDoc);
  });

  return reviewDoc;
}

export async function updateReviewModeration(
  reviewId: string,
  moderationStatus: ReviewModerationStatus,
  firestore: Firestore = db,
): Promise<void> {
  const reviewRef = doc(firestore, REVIEWS_COLLECTION, reviewId);
  await updateDoc(reviewRef, {
    moderationStatus,
    updatedAt: new Date().toISOString(),
  });
}

export async function saveAdminReviewReply(
  reviewId: string,
  adminReply: string,
  adminEmail: string,
  firestore: Firestore = db,
): Promise<void> {
  const trimmed = adminReply.trim();
  if (trimmed.length > 500) {
    throw new Error("Admin reply cannot exceed 500 characters.");
  }

  const now = new Date().toISOString();
  const reviewRef = doc(firestore, REVIEWS_COLLECTION, reviewId);
  await updateDoc(reviewRef, {
    adminReply: trimmed,
    adminRepliedAt: now,
    adminRepliedByEmail: adminEmail,
    updatedAt: now,
  });
}

export async function updateGoogleReviewVerification(
  reviewId: string,
  verified: boolean,
  adminEmail: string,
  firestore: Firestore = db,
): Promise<void> {
  const now = new Date().toISOString();
  const reviewRef = doc(firestore, REVIEWS_COLLECTION, reviewId);
  await updateDoc(reviewRef, {
    googleReviewVerified: verified,
    googleReviewVerifiedAt: verified ? now : "",
    googleReviewVerifiedBy: verified ? adminEmail : "",
    ...(verified ? { moderationStatus: "published" as const } : {}),
    updatedAt: now,
  });
}

export async function markCustomerGoogleReviewSubmitted(
  reviewId: string,
  firestore: Firestore = customerDb,
): Promise<void> {
  const reviewRef = doc(firestore, REVIEWS_COLLECTION, reviewId);
  await updateDoc(reviewRef, {
    googleReviewSubmitted: true,
    updatedAt: new Date().toISOString(),
  });
}

export function subscribeToPublishedReviews(
  onReviews: (reviews: CustomerReview[]) => void,
  onError?: (error: Error) => void,
  firestore: Firestore = customerDb,
): Unsubscribe {
  const q = query(
    collection(firestore, REVIEWS_COLLECTION),
    where("moderationStatus", "==", "published"),
    limit(150),
  );

  return onSnapshot(
    q,
    (snapshot) => {
      const items = snapshot.docs
        .map((d) => d.data() as CustomerReview)
        .sort(
          (a, b) =>
            new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
        );
      onReviews(items);
    },
    (error) => onError?.(error),
  );
}

export function subscribeToCustomerOwnReviews(
  ownerUid: string,
  onReviews: (reviews: CustomerReview[]) => void,
  onError?: (error: Error) => void,
  firestore: Firestore = customerDb,
): Unsubscribe {
  const q = query(
    collection(firestore, REVIEWS_COLLECTION),
    where("ownerUid", "==", ownerUid),
    limit(100),
  );

  return onSnapshot(
    q,
    (snapshot) => {
      onReviews(snapshot.docs.map((d) => d.data() as CustomerReview));
    },
    (error) => onError?.(error),
  );
}

export function subscribeToAllReviews(
  onReviews: (reviews: CustomerReview[]) => void,
  onError?: (error: Error) => void,
  firestore: Firestore = db,
): Unsubscribe {
  const q = query(
    collection(firestore, REVIEWS_COLLECTION),
    orderBy("createdAt", "desc"),
    limit(200),
  );

  return onSnapshot(
    q,
    (snapshot) => {
      onReviews(snapshot.docs.map((d) => d.data() as CustomerReview));
    },
    (error) => onError?.(error),
  );
}
