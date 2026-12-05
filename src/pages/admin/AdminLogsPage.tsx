import StaffHistoryPage from "../staff/StaffHistoryPage";

export default function AdminLogsPage() {
  return (
    <div>
      <div
        style={{
          maxWidth: "1360px",
          margin: "20px auto 0",
          padding: "0 24px",
        }}
      >
        <div
          style={{
            padding: "14px 18px",
            background: "#fff8eb",
            border: "1px solid #f0d7a7",
            borderRadius: "12px",
            fontSize: "13px",
            color: "#6b4a13",
            lineHeight: 1.5,
          }}
        >
          <strong>Audit Notice:</strong> Showing current browser-recorded staff
          activity events below. Shared cross-device Firestore audit logs
          covering item cancellations, manual payments, refunds, and stock edits
          will be added across Phases 3–13.
        </div>
      </div>

      <StaffHistoryPage />
    </div>
  );
}
