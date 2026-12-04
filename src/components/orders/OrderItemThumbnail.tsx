import { useState } from "react";
import { CupSoda, UtensilsCrossed } from "lucide-react";

import { useMenu } from "../../context/MenuContext";
import type { OrderItem } from "../../types/Order";
import { getOrderItemImage, isStaffCounterItem } from "../../utils/kitchenItems";

import "./OrderItemThumbnail.css";

interface OrderItemThumbnailProps {
  item: OrderItem;
  size?: "sm" | "md";
}

/**
 * Displays a square rounded product thumbnail for Kitchen and Staff order rows,
 * resolving live menu images first and falling back to category icons.
 */
export default function OrderItemThumbnail({
  item,
  size = "md",
}: OrderItemThumbnailProps) {
  const { getItemById } = useMenu();
  const [failedSrc, setFailedSrc] = useState<string | null>(null);

  const imageSrc = getOrderItemImage(item, getItemById);
  const showImage = Boolean(imageSrc && failedSrc !== imageSrc);
  const isStaffItem = isStaffCounterItem(item, getItemById);

  return (
    <div
      className={`order-item-thumb order-item-thumb-${size}${
        isStaffItem ? " is-staff-item" : ""
      }`}
    >
      {showImage ? (
        <img
          src={imageSrc}
          alt={item.name}
          loading="lazy"
          onError={() => setFailedSrc(imageSrc ?? null)}
        />
      ) : isStaffItem ? (
        <CupSoda size={size === "sm" ? 16 : 20} />
      ) : (
        <UtensilsCrossed size={size === "sm" ? 16 : 20} />
      )}
    </div>
  );
}
