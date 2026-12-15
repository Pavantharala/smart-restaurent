import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { deleteApp, initializeApp } from "firebase/app";
import {
  createUserWithEmailAndPassword,
  inMemoryPersistence,
  initializeAuth,
  signOut,
} from "firebase/auth";
import {
  collection,
  doc,
  onSnapshot,
  setDoc,
  updateDoc,
} from "firebase/firestore";
import {
  ChefHat,
  ClipboardList,
  CreditCard,
  Download,
  PhoneCall,
  Power,
  ReceiptText,
  RotateCcw,
  Settings,
  ShieldCheck,
  UserCheck,
  UserPlus,
  Users,
} from "lucide-react";

import { app, db } from "../../firebase";
import { useAuth } from "../../context/AuthContext";
import { useOrder } from "../../context/OrderContext";
import { usePos } from "../../context/PosContext";
import { useInventory } from "../../context/InventoryContext";
import { subscribeToCashReconciliations } from "../../services/paymentFirestore";
import type { CashReconciliationRecord } from "../../types/Financial";
import { formatCurrency } from "../../utils/formatCurrency";

import "./AdminStaffPage.css";

interface StaffAccountDoc {
  uid: string;
  email: string;
  name?: string;
  role: "admin" | "staff" | "kitchen";
  active: boolean;
  updatedAt?: string;
}

type RoleFilter = "all" | "admin" | "staff" | "kitchen" | "inactive";

function getLocalDateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function isoToLocalDateKey(iso: string | undefined): string {
  if (!iso) return "";
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso.slice(0, 10);
  return getLocalDateKey(parsed);
}

export default function AdminStaffPage() {
  const { user, role } = useAuth();
  const { orders } = useOrder();
  const { posTransactions } = usePos();
  const { reportSummary } = useInventory();

  const [accounts, setAccounts] = useState<StaffAccountDoc[]>([]);
  const [directoryWarning, setDirectoryWarning] = useState("");
  const [statusMessage, setStatusMessage] = useState("");
  const [errorMessage, setErrorMessage] = useState("");
  const [roleFilter, setRoleFilter] = useState<RoleFilter>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [updatingUid, setUpdatingUid] = useState<string | null>(null);
  const [newStaffName, setNewStaffName] = useState("");
  const [newStaffEmail, setNewStaffEmail] = useState("");
  const [newStaffPassword, setNewStaffPassword] = useState("");
  const [newStaffRole, setNewStaffRole] = useState<"staff" | "kitchen" | "admin">("staff");
  const [creatingAccount, setCreatingAccount] = useState(false);
  const [reconciliations, setReconciliations] = useState<
    CashReconciliationRecord[]
  >([]);

  const todayKey = getLocalDateKey(new Date());

  useEffect(() => {
    if (!user?.uid || user.uid.startsWith("local-") || role !== "admin") {
      return undefined;
    }

    const unsubUsers = onSnapshot(
      collection(db, "users"),
      (snapshot) => {
        const list: StaffAccountDoc[] = snapshot.docs.map((snap) => {
          const data = snap.data() as Partial<StaffAccountDoc>;
          const normalizedRole =
            data.role === "admin" || data.role === "kitchen"
              ? data.role
              : "staff";
          return {
            uid: snap.id,
            email:
              typeof data.email === "string" && data.email.trim()
                ? data.email.trim()
                : snap.id,
            name: typeof data.name === "string" ? data.name.trim() : undefined,
            role: normalizedRole,
            active: data.active !== false,
            updatedAt:
              typeof data.updatedAt === "string" ? data.updatedAt : undefined,
          };
        });
        list.sort((a, b) => a.email.localeCompare(b.email));
        setAccounts(list);
        setDirectoryWarning("");
      },
      (err) => {
        if ((err as { code?: string }).code === "permission-denied") {
          setDirectoryWarning(
            "Firestore rules update pending for `users` directory listing. Live operator activity from orders & POS bills is still shown below; publish firestore.rules to toggle team roles and active access directly.",
          );
          return;
        }
        setDirectoryWarning(
          err instanceof Error ? err.message : "Could not load team directory.",
        );
      },
    );

    const unsubRecon = subscribeToCashReconciliations(
      (rows) => setReconciliations(rows),
      () => undefined,
    );

    return () => {
      unsubUsers();
      unsubRecon();
    };
  }, [user?.uid, role]);

  const pendingOps = useMemo(() => {
    const pendingPayments = orders.filter(
      (order) =>
        order.status !== "cancelled" &&
        (order.paymentStatus === "pending" ||
          (order.additionalBatches ?? []).some(
            (b) => b.status !== "cancelled" && b.paymentStatus === "pending",
          )),
    ).length;

    const pendingRoomCalls = orders.filter(
      (order) =>
        order.type === "room-service" &&
        order.status !== "cancelled" &&
        order.status !== "completed" &&
        !order.roomCallVerified,
    ).length;

    const activeOrders = orders.filter(
      (order) => order.status !== "cancelled" && order.status !== "completed",
    ).length;

    const todayClosings = reconciliations.filter(
      (rec) =>
        rec.shiftDate === todayKey ||
        isoToLocalDateKey(rec.closedAt) === todayKey,
    ).length;

    const todayPosBills = posTransactions.filter(
      (tx) =>
        tx.status === "completed" &&
        isoToLocalDateKey(tx.createdAt) === todayKey,
    );

    let todayOnlineCash = 0;
    for (const order of orders) {
      if (order.status === "cancelled") continue;
      if (
        order.paymentStatus === "paid" &&
        isoToLocalDateKey(order.verifiedAt || order.updatedAt || order.createdAt) === todayKey
      ) {
        if (order.isSplitPayment && (order.paymentRecords ?? []).length > 0) {
          for (const rec of order.paymentRecords ?? []) {
            if (rec.method === "cash" || rec.method === "counter") {
              todayOnlineCash += rec.amountReceived;
            }
          }
        } else if (order.paymentMethod === "counter") {
          todayOnlineCash += order.collectedAmount ?? order.totalAmount;
        }
      }
      for (const batch of order.additionalBatches ?? []) {
        if (
          batch.status !== "cancelled" &&
          batch.paymentStatus === "paid" &&
          batch.paymentMethod === "counter" &&
          isoToLocalDateKey(batch.verifiedAt || batch.updatedAt || batch.createdAt) === todayKey
        ) {
          todayOnlineCash += batch.collectedAmount ?? batch.totalAmount;
        }
      }
    }

    const todayPosCash = todayPosBills.reduce((s, tx) => s + tx.cashReceived, 0);

    return {
      pendingPayments,
      pendingRoomCalls,
      activeOrders,
      todayClosings,
      todayPosCount: todayPosBills.length,
      todayPosTotal: todayPosBills.reduce((s, tx) => s + tx.totalAmount, 0),
      todayOnlineCash: Math.round(todayOnlineCash * 100) / 100,
      todayPosCash: Math.round(todayPosCash * 100) / 100,
      todayExpectedCashSales:
        Math.round((todayOnlineCash + todayPosCash) * 100) / 100,
    };
  }, [orders, posTransactions, reconciliations, todayKey]);

  const staffMetrics = useMemo(() => {
    const map = new Map<
      string,
      {
        actor: string;
        uid?: string;
        roleHint?: string;
        posCount: number;
        posTotal: number;
        verifiedOrdersCount: number;
        drawerClosingsCount: number;
        lastSeenAt?: string;
      }
    >();

    function getOrCreate(actorRaw: string, uid?: string, roleHint?: string) {
      const key = actorRaw.trim().toLowerCase();
      const existing = map.get(key);
      if (existing) {
        if (!existing.uid && uid) existing.uid = uid;
        if (!existing.roleHint && roleHint) existing.roleHint = roleHint;
        return existing;
      }
      const created = {
        actor: actorRaw.trim() || uid || "Staff",
        uid,
        roleHint,
        posCount: 0,
        posTotal: 0,
        verifiedOrdersCount: 0,
        drawerClosingsCount: 0,
        lastSeenAt: undefined as string | undefined,
      };
      map.set(key, created);
      return created;
    }

    for (const tx of posTransactions) {
      if (tx.status !== "completed") continue;
      const entry = getOrCreate(
        tx.cashierEmail || tx.cashierUid,
        tx.cashierUid,
        tx.cashierRole,
      );
      entry.posCount += 1;
      entry.posTotal += tx.totalAmount;
      if (!entry.lastSeenAt || tx.createdAt > entry.lastSeenAt) {
        entry.lastSeenAt = tx.createdAt;
      }
    }

    for (const order of orders) {
      if (order.verifiedByEmail || order.verifiedByUid) {
        const entry = getOrCreate(
          order.verifiedByEmail || order.verifiedByUid || "Staff",
          order.verifiedByUid,
        );
        entry.verifiedOrdersCount += 1;
      }
    }

    for (const drawer of reconciliations) {
      const entry = getOrCreate(
        drawer.staffEmail || drawer.staffUid,
        drawer.staffUid,
      );
      entry.drawerClosingsCount += 1;
    }

    return Array.from(map.values()).sort(
      (a, b) => b.posTotal - a.posTotal || b.verifiedOrdersCount - a.verifiedOrdersCount,
    );
  }, [posTransactions, orders, reconciliations]);

  const filteredAccounts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return accounts.filter((acc) => {
      if (roleFilter === "inactive" && acc.active) return false;
      if (
        roleFilter !== "all" &&
        roleFilter !== "inactive" &&
        acc.role !== roleFilter
      ) {
        return false;
      }
      if (!q) return true;
      return (
        acc.email.toLowerCase().includes(q) ||
        (acc.name ?? "").toLowerCase().includes(q) ||
        acc.uid.toLowerCase().includes(q)
      );
    });
  }, [accounts, roleFilter, searchQuery]);

  async function handleRoleChange(
    target: StaffAccountDoc,
    nextRole: "admin" | "staff" | "kitchen",
  ) {
    if (target.uid === user?.uid) {
      setErrorMessage("You cannot change your own active Admin role from here.");
      return;
    }
    setErrorMessage("");
    setStatusMessage("");
    setUpdatingUid(target.uid);
    try {
      await updateDoc(doc(db, "users", target.uid), {
        role: nextRole,
        active: target.active,
        updatedAt: new Date().toISOString(),
      });
      setStatusMessage(
        `Updated ${target.email} role to ${nextRole.toUpperCase()}.`,
      );
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : "Failed to update account role.",
      );
    } finally {
      setUpdatingUid(null);
    }
  }

  async function handleCreateStaffAccount(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage("");
    setStatusMessage("");

    const email = newStaffEmail.trim().toLowerCase();
    const name = newStaffName.trim();
    const password = newStaffPassword;

    if (!email || !email.includes("@")) {
      setErrorMessage("Please enter a valid work email address.");
      return;
    }
    if (password.length < 6) {
      setErrorMessage("Temporary password must be at least 6 characters.");
      return;
    }
    if (!user?.uid || user.uid.startsWith("local-")) {
      setErrorMessage("Sign in with a live Firebase Admin account to create team logins.");
      return;
    }

    setCreatingAccount(true);
    const provisionAppName = `staff-provision-${Date.now()}`;
    const secondaryApp = initializeApp(app.options, provisionAppName);
    try {
      const secondaryAuth = initializeAuth(secondaryApp, {
        persistence: inMemoryPersistence,
      });
      const credential = await createUserWithEmailAndPassword(
        secondaryAuth,
        email,
        password,
      );
      const createdUid = credential.user.uid;
      await signOut(secondaryAuth);

      const now = new Date().toISOString();
      await setDoc(doc(db, "users", createdUid), {
        email,
        ...(name ? { name } : {}),
        role: newStaffRole,
        active: true,
        createdAt: now,
        updatedAt: now,
      });

      setNewStaffName("");
      setNewStaffEmail("");
      setNewStaffPassword("");
      setNewStaffRole("staff");
      setStatusMessage(
        `Created ${newStaffRole.toUpperCase()} account for ${email}. They can now sign in on /login.`,
      );
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : "Could not create team account.";
      setErrorMessage(
        msg.includes("email-already-in-use")
          ? "That email already exists in Firebase Authentication. If missing from this directory, create/update its `users/{uid}` role document in Firebase Console."
          : msg,
      );
    } finally {
      await deleteApp(secondaryApp).catch(() => undefined);
      setCreatingAccount(false);
    }
  }

  async function handleToggleActive(target: StaffAccountDoc) {
    if (target.uid === user?.uid) {
      setErrorMessage("You cannot suspend your own signed-in Admin account.");
      return;
    }
    setErrorMessage("");
    setStatusMessage("");
    setUpdatingUid(target.uid);
    try {
      const nextActive = !target.active;
      await updateDoc(doc(db, "users", target.uid), {
        role: target.role,
        active: nextActive,
        updatedAt: new Date().toISOString(),
      });
      setStatusMessage(
        `${target.email} is now ${nextActive ? "ACTIVE" : "SUSPENDED"}.`,
      );
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : "Failed to update account status.",
      );
    } finally {
      setUpdatingUid(null);
    }
  }

  function exportStaffSummaryCsv() {
    const rows: string[][] = [
      [
        "Operator",
        "Role",
        "POS Bills",
        "POS Revenue",
        "Verified Payments",
        "Drawer Closings",
      ],
      ...staffMetrics.map((m) => [
        m.actor,
        m.roleHint ?? "staff",
        String(m.posCount),
        m.posTotal.toFixed(2),
        String(m.verifiedOrdersCount),
        String(m.drawerClosingsCount),
      ]),
    ];
    const csv = rows
      .map((row) =>
        row
          .map((cell) => {
            const s = String(cell ?? "");
            return s.includes(",") || s.includes('"')
              ? `"${s.replace(/"/g, '""')}"`
              : s;
          })
          .join(","),
      )
      .join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `staff-activity-${todayKey}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }

  return (
    <div className="astaff-page">
      <header className="astaff-header">
        <div>
          <p className="astaff-eyebrow">STAFF &amp; ACCESS CONTROL</p>
          <h1>Staff Team, Pending Actions &amp; Role Management</h1>
          <p>
            Manage team roles, monitor pending cashier/floor approvals, and jump straight into billing, payments, or shift audits.
          </p>
        </div>

        <div className="astaff-action-bar">
          <Link to="/admin/billing" className="astaff-btn-primary">
            <ReceiptText size={15} />
            Open Counter Billing
          </Link>
          <Link to="/staff" className="astaff-btn-burgundy">
            <Users size={15} />
            Open Staff Portal
          </Link>
          <Link to="/admin/payments" className="astaff-btn">
            <CreditCard size={15} />
            Payments ({pendingOps.pendingPayments})
          </Link>
          <Link to="/staff/reversals" className="astaff-btn">
            <RotateCcw size={15} />
            Returns / Reversals
          </Link>
          <button
            type="button"
            className="astaff-btn"
            onClick={exportStaffSummaryCsv}
          >
            <Download size={15} />
            Export Activity CSV
          </button>
        </div>
      </header>

      {directoryWarning && (
        <div className="astaff-banner-info" role="status">
          {directoryWarning}
        </div>
      )}
      {statusMessage && (
        <div className="astaff-banner-ok" role="status">
          ✓ {statusMessage}
        </div>
      )}
      {errorMessage && (
        <div
          role="alert"
          style={{
            padding: "12px 15px",
            borderRadius: "12px",
            background: "#fef2f2",
            border: "1px solid #fecaca",
            color: "#991b1b",
            fontWeight: 700,
            fontSize: "0.86rem",
          }}
        >
          {errorMessage}
        </div>
      )}

      <div className="astaff-kpi-grid">
        <article className="astaff-kpi-card">
          <span>Signed-In Operator</span>
          <strong style={{ fontSize: "1.1rem", overflowWrap: "anywhere" }}>
            {user?.email || "Admin"}
          </strong>
          <small>Role: {(role || "admin").toUpperCase()}</small>
        </article>

        <article className="astaff-kpi-card">
          <span>Pending Payment Checks</span>
          <strong>{pendingOps.pendingPayments}</strong>
          <small>{pendingOps.activeOrders} active orders open right now</small>
        </article>

        <article className="astaff-kpi-card">
          <span>Today Counter Sales</span>
          <strong>{formatCurrency(pendingOps.todayPosTotal)}</strong>
          <small>{pendingOps.todayPosCount} receipts generated today</small>
        </article>

        <article className="astaff-kpi-card">
          <span>Low / Out Stock Items</span>
          <strong>{reportSummary.lowStockCount + reportSummary.outOfStockCount}</strong>
          <small>
            {reportSummary.lowStockCount} low stock · {reportSummary.outOfStockCount} out
          </small>
        </article>
      </div>

      {/* PENDING APPROVALS & QUICK WORKFLOW BUTTONS */}
      <section className="astaff-panel">
        <div className="astaff-panel-head">
          <h2>Pending Operational Actions &amp; Quick Controls</h2>
          <Link to="/admin/settings" className="astaff-btn">
            <Settings size={14} />
            Staff Blind Cash &amp; Security Settings
          </Link>
        </div>

        <div className="astaff-pending-grid">
          <div
            className={`astaff-pending-card ${
              pendingOps.pendingPayments > 0 ? "has-pending" : ""
            }`}
          >
            <div>
              <div className="astaff-pending-title">
                <strong>UPI &amp; Payment Verifications</strong>
                <span
                  className={`astaff-badge ${
                    pendingOps.pendingPayments > 0 ? "warn" : "ok"
                  }`}
                >
                  {pendingOps.pendingPayments} Pending
                </span>
              </div>
              <p style={{ margin: "6px 0 0", fontSize: "0.82rem", color: "#64748b" }}>
                Approve manual UPI / counter settlements waiting for confirmation.
              </p>
            </div>
            <Link to="/admin/payments" className="astaff-btn-primary">
              <CreditCard size={14} />
              Open Payment Approvals →
            </Link>
          </div>

          <div
            className={`astaff-pending-card ${
              pendingOps.pendingRoomCalls > 0 ? "has-pending" : ""
            }`}
          >
            <div>
              <div className="astaff-pending-title">
                <strong>Partner Lodge Room Calls</strong>
                <span
                  className={`astaff-badge ${
                    pendingOps.pendingRoomCalls > 0 ? "warn" : "ok"
                  }`}
                >
                  {pendingOps.pendingRoomCalls} Pending
                </span>
              </div>
              <p style={{ margin: "6px 0 0", fontSize: "0.82rem", color: "#64748b" }}>
                Call guests to confirm Room Service orders and assign runners.
              </p>
            </div>
            <Link to="/admin/orders" className="astaff-btn-burgundy">
              <PhoneCall size={14} />
              Verify Room Orders →
            </Link>
          </div>

          <div className="astaff-pending-card">
            <div>
              <div className="astaff-pending-title">
                <strong>Today Shift Drawer Closings</strong>
                <span className="astaff-badge ok">
                  {pendingOps.todayClosings} Recorded Today
                </span>
              </div>
              <p style={{ margin: "6px 0 0", fontSize: "0.82rem", color: "#64748b" }}>
                Review blind cash counts, cash variance, and closing logs.
              </p>
            </div>
            <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
              <Link to="/admin/payments" className="astaff-btn">
                Cash Drawer Log
              </Link>
              <Link to="/admin/logs" className="astaff-btn">
                Security Audit Logs
              </Link>
            </div>
          </div>

          <div className="astaff-pending-card">
            <div>
              <div className="astaff-pending-title">
                <strong>Kitchen &amp; Floor Operations</strong>
                <span className="astaff-badge role-kitchen">Live Tools</span>
              </div>
              <p style={{ margin: "6px 0 0", fontSize: "0.82rem", color: "#64748b" }}>
                Jump straight to Kitchen Display, Stock Barcodes, or Reversals.
              </p>
            </div>
            <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
              <Link to="/admin/kitchen" className="astaff-btn">
                <ChefHat size={14} />
                Kitchen
              </Link>
              <Link to="/admin/inventory" className="astaff-btn">
                <ClipboardList size={14} />
                Inventory
              </Link>
              <Link to="/staff/reversals" className="astaff-btn">
                <RotateCcw size={14} />
                Reversals
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* ADD NEW STAFF / KITCHEN / ADMIN ACCOUNT */}
      <section className="astaff-panel">
        <div className="astaff-panel-head">
          <div>
            <h2 style={{ display: "flex", alignItems: "center", gap: "8px" }}>
              <UserPlus size={18} />
              Add Team Login Account
            </h2>
            <p style={{ margin: "3px 0 0", fontSize: "0.84rem", color: "#64748b" }}>
              Provision a new Staff, Kitchen, or Admin login directly in Firebase Authentication &amp; Firestore without signing out of your Admin session.
            </p>
          </div>
        </div>

        <form
          onSubmit={(e) => void handleCreateStaffAccount(e)}
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))",
            gap: "12px",
            alignItems: "end",
          }}
        >
          <label style={{ display: "grid", gap: "4px", fontSize: "0.82rem", fontWeight: 600 }}>
            <span>Full Name (optional)</span>
            <input
              type="text"
              className="astaff-search"
              placeholder="e.g. Ravi Kumar"
              value={newStaffName}
              onChange={(e) => setNewStaffName(e.target.value)}
            />
          </label>

          <label style={{ display: "grid", gap: "4px", fontSize: "0.82rem", fontWeight: 600 }}>
            <span>Login Email *</span>
            <input
              type="email"
              required
              className="astaff-search"
              placeholder="staff@aromabakery.in"
              value={newStaffEmail}
              onChange={(e) => setNewStaffEmail(e.target.value)}
            />
          </label>

          <label style={{ display: "grid", gap: "4px", fontSize: "0.82rem", fontWeight: 600 }}>
            <span>Temporary Password *</span>
            <input
              type="password"
              required
              minLength={6}
              className="astaff-search"
              placeholder="Min 6 characters"
              value={newStaffPassword}
              onChange={(e) => setNewStaffPassword(e.target.value)}
            />
          </label>

          <label style={{ display: "grid", gap: "4px", fontSize: "0.82rem", fontWeight: 600 }}>
            <span>Assigned Role *</span>
            <select
              className="astaff-select"
              value={newStaffRole}
              onChange={(e) =>
                setNewStaffRole(e.target.value as "staff" | "kitchen" | "admin")
              }
            >
              <option value="staff">Staff (Cashier / POS / Floor)</option>
              <option value="kitchen">Kitchen (KDS)</option>
              <option value="admin">Admin</option>
            </select>
          </label>

          <button
            type="submit"
            disabled={creatingAccount}
            className="astaff-btn-primary"
            style={{ justifyContent: "center", height: "40px" }}
          >
            <UserPlus size={15} />
            {creatingAccount ? "Creating..." : "Create Account"}
          </button>
        </form>
      </section>

      {/* FIRESTORE TEAM ACCOUNTS DIRECTORY */}
      <section className="astaff-panel">
        <div className="astaff-panel-head">
          <h2>Team Accounts &amp; Role Permissions ({accounts.length})</h2>
          <div className="astaff-filter-row">
            <div className="astaff-chips">
              {(
                [
                  ["all", "All"],
                  ["staff", "Staff"],
                  ["kitchen", "Kitchen"],
                  ["admin", "Admin"],
                  ["inactive", "Suspended"],
                ] as [RoleFilter, string][]
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  className={`astaff-chip ${roleFilter === key ? "active" : ""}`}
                  onClick={() => setRoleFilter(key)}
                >
                  {label}
                </button>
              ))}
            </div>
            <input
              type="search"
              className="astaff-search"
              placeholder="Search email or UID..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>
        </div>

        {filteredAccounts.length === 0 ? (
          <p style={{ margin: 0, color: "#64748b", fontSize: "0.88rem" }}>
            {accounts.length === 0
              ? "No team accounts loaded yet (create Admin/Staff/Kitchen accounts in Firebase Auth + Firestore `users` or publish updated firestore.rules)."
              : "No accounts match the active filter."}
          </p>
        ) : (
          <div className="astaff-table-wrap">
            <table className="astaff-table">
              <thead>
                <tr>
                  <th>User / Email</th>
                  <th>Role</th>
                  <th>Access Status</th>
                  <th>Update Role</th>
                  <th>Account Action</th>
                </tr>
              </thead>
              <tbody>
                {filteredAccounts.map((acc) => {
                  const isSelf = acc.uid === user?.uid;
                  const busy = updatingUid === acc.uid;
                  return (
                    <tr key={acc.uid}>
                      <td>
                        <strong>{acc.name || acc.email}</strong>
                        <div style={{ fontSize: "0.75rem", color: "#64748b" }}>
                          {acc.email} · {acc.uid}
                        </div>
                      </td>
                      <td>
                        <span className={`astaff-badge role-${acc.role}`}>
                          {acc.role.toUpperCase()}
                        </span>
                      </td>
                      <td>
                        <span
                          className={`astaff-badge ${
                            acc.active ? "ok" : "warn"
                          }`}
                        >
                          {acc.active ? "Active" : "Suspended"}
                        </span>
                      </td>
                      <td>
                        <select
                          className="astaff-select"
                          disabled={isSelf || busy}
                          value={acc.role}
                          onChange={(e) =>
                            void handleRoleChange(
                              acc,
                              e.target.value as "admin" | "staff" | "kitchen",
                            )
                          }
                        >
                          <option value="staff">Staff</option>
                          <option value="kitchen">Kitchen</option>
                          <option value="admin">Admin</option>
                        </select>
                      </td>
                      <td>
                        <button
                          type="button"
                          className="astaff-btn"
                          disabled={isSelf || busy}
                          onClick={() => void handleToggleActive(acc)}
                        >
                          <Power size={14} />
                          {isSelf
                            ? "Current Session"
                            : acc.active
                              ? "Suspend Access"
                              : "Restore Access"}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* DAILY CASH COUNTER RECONCILIATION MONITOR (STAFF CLOSINGS & UNSUBMITTED ALERTS) */}
      <section className="astaff-panel">
        <div className="astaff-panel-head">
          <div>
            <h2>Daily Cash Counter Reconciliations ({reconciliations.length})</h2>
            <p style={{ margin: "3px 0 0", fontSize: "0.84rem", color: "#64748b" }}>
              Synced directly from Staff Home counter closings. Unsubmitted shifts remain flagged here with live system cash totals.
            </p>
          </div>
          <Link to="/admin/payments" className="astaff-btn">
            <CreditCard size={14} />
            Open Payments &amp; Drawer
          </Link>
        </div>

        {pendingOps.todayClosings === 0 ? (
          <div
            role="status"
            style={{
              padding: "13px 16px",
              borderRadius: "12px",
              background: "#fef2f2",
              border: "1px solid #fecaca",
              color: "#991b1b",
              display: "flex",
              flexWrap: "wrap",
              justifyContent: "space-between",
              alignItems: "center",
              gap: "10px",
              fontSize: "0.86rem",
            }}
          >
            <div>
              <strong>
                Pending Staff Cash Closing for Today ({todayKey}):
              </strong>{" "}
              Staff has not submitted today&apos;s Daily Cash Counter Reconciliation yet. Live recorded system cash sales:{" "}
              <strong>{formatCurrency(pendingOps.todayExpectedCashSales)}</strong>{" "}
              (Online {formatCurrency(pendingOps.todayOnlineCash)} + Counter{" "}
              {formatCurrency(pendingOps.todayPosCash)}).
            </div>
            <Link to="/staff#cash-closing" className="astaff-btn-burgundy">
              Open Staff Cash Closing →
            </Link>
          </div>
        ) : (
          <div className="astaff-banner-ok">
            ✓ Today ({todayKey}) has {pendingOps.todayClosings} submitted Cash Counter Reconciliation record(s). Live Cash Sales so far: {formatCurrency(pendingOps.todayExpectedCashSales)}.
          </div>
        )}

        {reconciliations.length > 0 && (
          <div className="astaff-table-wrap">
            <table className="astaff-table">
              <thead>
                <tr>
                  <th>Shift Date</th>
                  <th>Staff Name / Account</th>
                  <th>Opening Cash</th>
                  <th>Verified Cash Sales</th>
                  <th>Refunds / Exp / Drops</th>
                  <th>Expected Closing</th>
                  <th>Submitted Cash</th>
                  <th>Variance</th>
                  <th>Mismatch Reason / Notes</th>
                </tr>
              </thead>
              <tbody>
                {reconciliations.map((rec) => {
                  const hasDiff = Math.abs(rec.difference) > 0.01;
                  const deductions =
                    rec.cashRefundsIssued +
                    rec.approvedExpenses +
                    rec.cashWithdrawals;
                  return (
                    <tr
                      key={rec.id}
                      style={hasDiff ? { background: "#fff7f8" } : undefined}
                    >
                      <td>
                        <strong>{rec.shiftDate}</strong>
                        <div style={{ fontSize: "0.73rem", color: "#64748b" }}>
                          {new Date(rec.closedAt).toLocaleTimeString([], {
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                        </div>
                      </td>
                      <td>
                        <strong>
                          {rec.staffName || rec.staffEmail || rec.staffUid}
                        </strong>
                        {rec.staffName && rec.staffEmail && (
                          <div style={{ fontSize: "0.74rem", color: "#64748b" }}>
                            {rec.staffEmail}
                          </div>
                        )}
                      </td>
                      <td>{formatCurrency(rec.openingCash)}</td>
                      <td>
                        <strong>{formatCurrency(rec.totalCashSales)}</strong>
                        <div style={{ fontSize: "0.73rem", color: "#64748b" }}>
                          Onl {formatCurrency(rec.cashSalesOnline)} + POS{" "}
                          {formatCurrency(rec.cashSalesPos)}
                        </div>
                      </td>
                      <td>{formatCurrency(deductions)}</td>
                      <td>
                        <strong>{formatCurrency(rec.expectedClosingCash)}</strong>
                      </td>
                      <td>
                        <strong>{formatCurrency(rec.actualClosingCash)}</strong>
                        {(rec.actualPhysicalCash !== undefined ||
                          rec.actualOnlineCash !== undefined) && (
                          <div style={{ fontSize: "0.73rem", color: "#64748b" }}>
                            Phys {formatCurrency(rec.actualPhysicalCash ?? 0)} + Onl{" "}
                            {formatCurrency(rec.actualOnlineCash ?? 0)}
                          </div>
                        )}
                      </td>
                      <td>
                        <span
                          className={`astaff-badge ${hasDiff ? "warn" : "ok"}`}
                        >
                          {rec.difference >= 0 ? "+" : ""}
                          {formatCurrency(rec.difference)}
                        </span>
                      </td>
                      <td style={{ minWidth: "180px" }}>
                        {rec.mismatchReason ? (
                          <span style={{ color: "#991b1b", fontWeight: 700 }}>
                            {rec.mismatchReason}
                          </span>
                        ) : (
                          rec.notes || "Exact match"
                        )}
                        {rec.mismatchReason && rec.notes && (
                          <div style={{ fontSize: "0.74rem", color: "#64748b" }}>
                            Note: {rec.notes}
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* LIVE OPERATOR ACTIVITY */}
      <section className="astaff-panel">
        <div className="astaff-panel-head">
          <h2>Operator Shift &amp; Billing Activity ({staffMetrics.length})</h2>
          <Link to="/admin/reports" className="astaff-btn">
            <ShieldCheck size={14} />
            Open Full Sales &amp; Staff Analytics
          </Link>
        </div>

        {staffMetrics.length === 0 ? (
          <p style={{ margin: 0, color: "#64748b", fontSize: "0.88rem" }}>
            No operator transactions recorded yet.
          </p>
        ) : (
          <div className="astaff-table-wrap">
            <table className="astaff-table">
              <thead>
                <tr>
                  <th>Operator</th>
                  <th>Role</th>
                  <th>Counter Bills</th>
                  <th>Counter Sales</th>
                  <th>Verified Payments</th>
                  <th>Drawer Closings</th>
                </tr>
              </thead>
              <tbody>
                {staffMetrics.map((m) => (
                  <tr key={m.actor}>
                    <td>
                      <strong style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}>
                        <UserCheck size={14} color="#0f766e" />
                        {m.actor}
                      </strong>
                    </td>
                    <td style={{ textTransform: "uppercase", fontWeight: 700, fontSize: "0.78rem" }}>
                      {m.roleHint || "staff"}
                    </td>
                    <td>{m.posCount}</td>
                    <td>
                      <strong>{formatCurrency(m.posTotal)}</strong>
                    </td>
                    <td>{m.verifiedOrdersCount}</td>
                    <td>{m.drawerClosingsCount}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
