export type ReviewScope = "restaurant" | "product";

export type ReviewModerationStatus = "published" | "hidden";

export interface CustomerReview {
  id: string;
  scope: ReviewScope;
  orderId: string;
  ownerUid: string;
  menuItemId?: string;
  menuItemName?: string;
  reviewerLabel: string;
  rating: number;
  comment: string;
  verifiedPurchase: true;
  moderationStatus: ReviewModerationStatus;
  googleReviewSubmitted?: boolean;
  googleReviewVerified?: boolean;
  googleReviewVerifiedAt?: string;
  googleReviewVerifiedBy?: string;
  adminReply?: string;
  adminRepliedAt?: string;
  adminRepliedByEmail?: string;
  createdAt: string;
  updatedAt: string;
}

export interface SubmitReviewInput {
  scope: ReviewScope;
  orderId: string;
  ownerUid: string;
  menuItemId?: string;
  menuItemName?: string;
  customerName?: string;
  rating: number;
  comment: string;
  googleReviewSubmitted?: boolean;
}

export interface ReviewSummaryStats {
  averageRating: number;
  totalReviews: number;
  breakdown: Record<1 | 2 | 3 | 4 | 5, number>;
}
