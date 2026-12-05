import { Star } from "lucide-react";

interface StarRatingProps {
  value: number;
  size?: number;
  interactive?: boolean;
  onChange?: (rating: number) => void;
}

export default function StarRating({
  value,
  size = 16,
  interactive = false,
  onChange,
}: StarRatingProps) {
  return (
    <span
      role={interactive ? "radiogroup" : undefined}
      aria-label={interactive ? "Select star rating" : `${value} out of 5 stars`}
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: interactive ? "4px" : "2px",
      }}
    >
      {[1, 2, 3, 4, 5].map((star) => {
        const filled = star <= Math.round(value);
        if (interactive && onChange) {
          return (
            <button
              key={star}
              type="button"
              role="radio"
              aria-checked={star === Math.round(value)}
              aria-label={`${star} ${star === 1 ? "star" : "stars"}`}
              onClick={() => onChange(star)}
              style={{
                padding: "3px",
                border: "none",
                background: "transparent",
                cursor: "pointer",
                display: "grid",
                placeItems: "center",
              }}
            >
              <Star
                size={size}
                fill={filled ? "#f59e0b" : "none"}
                color={filled ? "#d97706" : "#9ca3af"}
              />
            </button>
          );
        }

        return (
          <Star
            key={star}
            size={size}
            fill={filled ? "#f59e0b" : "none"}
            color={filled ? "#d97706" : "#cbd5e1"}
          />
        );
      })}
    </span>
  );
}
