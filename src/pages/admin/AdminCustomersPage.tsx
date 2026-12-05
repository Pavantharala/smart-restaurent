import { useMemo } from "react";
import { useOrder } from "../../context/OrderContext";
import { formatCurrency } from "../../utils/formatCurrency";
import AdminModuleScaffold from "../../components/admin/AdminModuleScaffold";

interface CustomerSummaryRow {
  key: string;
  name: string;
  orderCount: number;
  completedCount: number;
  totalSpent: number;
  lastOrderAt: string;
}

export default function AdminCustomersPage() {
  const { orders } = useOrder();

  const summary = useMemo(() => {
    const map = new Map<string, CustomerSummaryRow>();

    for (const order of orders) {
      const displayName = order.customer.name?.trim() || "Guest";
      const key =
        order.ownerUid ||
        order.customerId ||
        displayName.toLowerCase();

      const existing = map.get(key) ?? {
        key,
        name: displayName,
        orderCount: 0,
        completedCount: 0,
        totalSpent: 0,
        lastOrderAt: order.createdAt,
      };

      existing.orderCount += 1;
      if (order.status === "completed") {
        existing.completedCount += 1;
      }
      if (order.status !== "cancelled" && order.paymentStatus === "paid") {
        existing.totalSpent += order.totalAmount;
      }
      if (
        new Date(order.createdAt).getTime() >
        new Date(existing.lastOrderAt).getTime()
      ) {
        existing.lastOrderAt = order.createdAt;
        if (order.customer.name?.trim()) {
          existing.name = order.customer.name.trim();
        }
      }

      map.set(key, existing);
    }

    const rows = Array.from(map.values())
      .sort(
        (a, b) =>
          new Date(b.lastOrderAt).getTime() -
          new Date(a.lastOrderAt).getTime(),
      )
      .slice(0, 25);

    return {
      uniqueCustomers: map.size,
      repeatCustomers: Array.from(map.values()).filter(
        (row) => row.orderCount > 1,
      ).length,
      rows,
    };
  }, [orders]);

  return (
    <AdminModuleScaffold
      eyebrow="CUSTOMER DIRECTORY & LOYALTY · PHASE 13"
      title="Customers"
      subtitle="Live guest order history summary (private contact fields hidden) and upcoming Spark-safe Loyalty points."
      phaseLabel="Live Order Summary · Loyalty in Phase 13"
      description="Currently displaying customer visit counts derived directly from recorded orders without exposing personal contact details on screen. Dedicated Loyalty points, redemptions, and Admin reward rules will be added in Phase 13."
      plannedCapabilities={[
        "Loyalty points earned from eligible completed paid orders",
        "Controlled points redemption & reward balance history",
        "Admin-configured points rules (no external paid CRM required)",
        "Privacy-first directory keeping personal customer details restricted",
      ]}
      liveStats={[
        {
          label: "Unique Order Profiles",
          value: summary.uniqueCustomers,
          hint: "Distinct guests from recorded orders",
        },
        {
          label: "Repeat Guests",
          value: summary.repeatCustomers,
          hint: "Guests with 2+ orders",
        },
      ]}
      primaryAction={{ label: "View Orders", to: "/admin/orders" }}
      secondaryAction={{ label: "Back to Dashboard", to: "/admin" }}
    >
      {summary.rows.length > 0 && (
        <div
          style={{
            marginTop: "20px",
            background: "#ffffff",
            border: "1px solid #e6e8ec",
            borderRadius: "16px",
            overflowX: "auto",
          }}
        >
          <table
            style={{
              width: "100%",
              borderCollapse: "collapse",
              textAlign: "left",
              fontSize: "13px",
            }}
          >
            <thead>
              <tr
                style={{
                  background: "#f8f9fb",
                  color: "#5f6773",
                  fontSize: "11px",
                  textTransform: "uppercase",
                }}
              >
                <th style={{ padding: "12px 16px" }}>Guest</th>
                <th style={{ padding: "12px 16px" }}>Orders</th>
                <th style={{ padding: "12px 16px" }}>Completed</th>
                <th style={{ padding: "12px 16px" }}>Paid Spend</th>
                <th style={{ padding: "12px 16px" }}>Last Visit</th>
              </tr>
            </thead>
            <tbody>
              {summary.rows.map((row) => (
                <tr
                  key={row.key}
                  style={{ borderTop: "1px solid #eef0f4" }}
                >
                  <td style={{ padding: "12px 16px", fontWeight: 600 }}>
                    {row.name}
                  </td>
                  <td style={{ padding: "12px 16px" }}>{row.orderCount}</td>
                  <td style={{ padding: "12px 16px" }}>
                    {row.completedCount}
                  </td>
                  <td style={{ padding: "12px 16px" }}>
                    {formatCurrency(row.totalSpent)}
                  </td>
                  <td style={{ padding: "12px 16px", color: "#5f6773" }}>
                    {new Date(row.lastOrderAt).toLocaleDateString("en-IN", {
                      day: "2-digit",
                      month: "short",
                      year: "numeric",
                    })}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </AdminModuleScaffold>
  );
}
