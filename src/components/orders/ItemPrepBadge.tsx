import { useMenu } from "../../context/MenuContext";
import type { OrderAdditionBatch, OrderItem, OrderStatus } from "../../types/Order";
import {
  getCustomerItemPrepDisplay,
  type CustomerItemPrepTone,
} from "../../utils/kitchenItems";

interface ItemPrepBadgeProps {
  item: OrderItem;
  orderStatus: OrderStatus;
  batchStatus?: OrderAdditionBatch["status"];
}

const TONE_STYLES: Record<
  CustomerItemPrepTone,
  { background: string; color: string; border: string }
> = {
  queued: {
    background: "#F7ECE5",
    color: "#4E4541",
    border: "1px solid #D1C4BE",
  },
  accepted: {
    background: "#E0F2FE",
    color: "#075985",
    border: "1px solid #BAE6FD",
  },
  preparing: {
    background: "#FFF0E5",
    color: "#994700",
    border: "1px solid #FD934C",
  },
  ready: {
    background: "#E6F4EC",
    color: "#1B6B46",
    border: "1px solid #A7DFC0",
  },
  served: {
    background: "#1B6B46",
    color: "#FFFFFF",
    border: "1px solid #1B6B46",
  },
  counter: {
    background: "#FDF1EB",
    color: "#432B1C",
    border: "1px solid #D1C4BE",
  },
  danger: {
    background: "#FFDAD5",
    color: "#930009",
    border: "1px solid #F5A39B",
  },
};

export default function ItemPrepBadge({
  item,
  orderStatus,
  batchStatus,
}: ItemPrepBadgeProps) {
  const { getItemById } = useMenu();
  const { label, tone } = getCustomerItemPrepDisplay(
    item,
    orderStatus,
    batchStatus,
    getItemById,
  );
  const style = TONE_STYLES[tone];

  return (
    <span
      className={`item-prep-badge tone-${tone}`}
      style={{
        display: "inline-flex",
        alignItems: "center",
        padding: "2px 9px",
        borderRadius: "999px",
        fontSize: "11px",
        fontWeight: 600,
        letterSpacing: "0.02em",
        lineHeight: 1.4,
        whiteSpace: "nowrap",
        ...style,
      }}
    >
      {label}
    </span>
  );
}
