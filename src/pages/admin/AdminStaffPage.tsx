import AdminModuleScaffold from "../../components/admin/AdminModuleScaffold";
import { useAuth } from "../../context/AuthContext";

export default function AdminStaffPage() {
  const { user, role } = useAuth();

  return (
    <AdminModuleScaffold
      eyebrow="ACCESS & ROLES · PHASE 13"
      title="Staff Management"
      subtitle="Manage Admin, Staff, and Kitchen accounts and role permissions on Firebase Spark."
      phaseLabel="Scheduled: Phase 13"
      description="Staff role assignment, account activation/deactivation toggles, and granular operation permissions (backed by the Firestore `users` collection and updated security rules) will be completed in Phase 13 without needing Firebase Blaze Admin SDK."
      plannedCapabilities={[
        "List Admin, Staff & Kitchen accounts stored in Firestore `users`",
        "Assign/update role (`admin`, `staff`, `kitchen`) with rules enforcement",
        "Enable or deactivate staff access cleanly via `active` flag",
        "Spark-compatible onboarding without signing out the active Admin",
      ]}
      liveStats={[
        {
          label: "Signed-in Operator",
          value: user?.email || "Admin",
          hint: `Current role: ${role || "admin"}`,
        },
      ]}
      primaryAction={{ label: "Open Settings", to: "/admin/settings" }}
      secondaryAction={{ label: "Back to Dashboard", to: "/admin" }}
    />
  );
}
