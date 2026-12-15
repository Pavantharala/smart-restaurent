
// SMART CAFE - FIREBASE STAFF / KITCHEN / ADMIN LOGIN
// Production login uses Firebase Authentication.
// Local development access is available only in DEV mode.

import { useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useAuth } from "../../context/AuthContext";

import "./AuthPages.css";

export default function LoginPage() {
  const {
    loginLocal,
    loginWithEmailPassword,
    sendPasswordReset,
    loading,
  } = useAuth();

  const navigate = useNavigate();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [resettingPassword, setResettingPassword] = useState(false);
  const [error, setError] = useState("");
  const [resetMessage, setResetMessage] = useState("");

  function navigateByRole(role: "admin" | "staff" | "kitchen") {
    if (role === "admin") {
      navigate("/admin", { replace: true });
    } else if (role === "staff") {
      navigate("/staff", { replace: true });
    } else {
      navigate("/kitchen", { replace: true });
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    setError("");
    setSubmitting(true);

    try {
      const role = await loginWithEmailPassword(email, password);

      if (role) {
        navigateByRole(role);
      } else {
        setError(
          "This account does not have an authorized Admin, Staff or Kitchen role.",
        );
      }
    } catch (err: unknown) {
      const errorCode =
        typeof err === "object" &&
        err !== null &&
        "code" in err &&
        typeof err.code === "string"
          ? err.code
          : "";

      if (errorCode === "auth/invalid-credential") {
        setError("Incorrect email or password.");
      } else if (errorCode === "auth/too-many-requests") {
        setError("Too many attempts. Please try again later.");
      } else if (errorCode === "auth/network-request-failed") {
        setError("Network error. Check your internet connection.");
      } else {
        setError(
          err instanceof Error
            ? err.message
            : "Login failed. Please try again.",
        );
      }
    } finally {
      setSubmitting(false);
    }
  }

  async function handleForgotPassword() {
    setError("");
    setResetMessage("");
    const cleanEmail = email.trim();
    if (!cleanEmail) {
      setError("Enter your registered Staff/Admin email address first, then click Forgot Password.");
      return;
    }
    setResettingPassword(true);
    try {
      await sendPasswordReset(cleanEmail);
      setResetMessage(
        `Password reset email sent to ${cleanEmail}. Check your inbox (and spam folder) for the reset link.`,
      );
    } catch (err: unknown) {
      const code =
        typeof err === "object" &&
        err !== null &&
        "code" in err &&
        typeof err.code === "string"
          ? err.code
          : "";
      if (code === "auth/invalid-email") {
        setError("Enter a valid email address.");
      } else if (code === "auth/user-not-found") {
        setError("No account found with this email. Contact your Admin.");
      } else if (code === "auth/too-many-requests") {
        setError("Too many reset attempts. Please wait a few minutes and try again.");
      } else {
        setError(
          err instanceof Error
            ? err.message
            : "Could not send password reset email.",
        );
      }
    } finally {
      setResettingPassword(false);
    }
  }

  function handleLocalLogin(role: "admin" | "staff" | "kitchen") {
    if (!import.meta.env.DEV) return;

    loginLocal(role);
    navigateByRole(role);
  }

  if (loading && !submitting) {
    return (
      <main className="login-page">
        <section className="login-card">
          <div className="login-brand-header">
            <span className="login-brand-monogram">AB</span>
            <div>
              <h1>Aroma Bakery</h1>
              <span className="login-brand-tagline">
                Sweets &amp; Bakery · Fresh Kitchen
              </span>
            </div>
          </div>
          <p>Checking authentication...</p>
        </section>
      </main>
    );
  }

  return (
    <main className="login-page">
      <section className="login-card">
        <div className="login-brand-header">
          <span className="login-brand-monogram">AB</span>
          <div>
            <h1>Aroma Bakery</h1>
            <span className="login-brand-tagline">
              Sweets &amp; Bakery · Staff Portal
            </span>
          </div>
        </div>
        <h2>Staff, Kitchen &amp; Admin Login</h2>

        <p>
          Sign in using your authorized Aroma Bakery account to access counter billing, live KDS, and admin controls.
        </p>

        <form onSubmit={handleSubmit}>
          <div className="form-group">
            <label htmlFor="login-email">Email address</label>

            <input
              id="login-email"
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="Enter your email"
              autoComplete="username"
              required
            />
          </div>

          <div className="form-group">
            <label htmlFor="login-password">Password</label>

            <input
              id="login-password"
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              placeholder="Enter your password"
              autoComplete="current-password"
              required
            />
          </div>

          {error && (
            <p className="login-error" role="alert">
              {error}
            </p>
          )}

          {resetMessage && (
            <p
              role="status"
              style={{
                margin: "0 0 12px",
                padding: "10px 12px",
                borderRadius: "8px",
                background: "#ecfdf5",
                border: "1px solid #86efac",
                color: "#166534",
                fontSize: "0.86rem",
                fontWeight: 600,
              }}
            >
              {resetMessage}
            </p>
          )}

          <button
            type="submit"
            disabled={submitting || loading || resettingPassword}
          >
            {submitting ? "Signing in..." : "Sign In"}
          </button>

          <div style={{ marginTop: "10px", textAlign: "right" }}>
            <button
              type="button"
              disabled={resettingPassword || submitting}
              onClick={() => void handleForgotPassword()}
              style={{
                background: "transparent",
                border: "none",
                color: "#994700",
                fontSize: "0.85rem",
                fontWeight: 600,
                cursor: "pointer",
                padding: "4px 0",
                textDecoration: "underline",
              }}
            >
              {resettingPassword ? "Sending reset link..." : "Forgot password?"}
            </button>
          </div>
        </form>

        {import.meta.env.DEV && (
          <div className="login-dev-panel">
            <p>Local development testing</p>

            <button
              type="button"
              className="login-dev-button"
              onClick={() => handleLocalLogin("admin")}
            >
              Continue as Admin (Local)
            </button>

            <button
              type="button"
              className="login-dev-button"
              onClick={() => handleLocalLogin("staff")}
            >
              Continue as Staff (Local)
            </button>

            <button
              type="button"
              className="login-dev-button"
              onClick={() => handleLocalLogin("kitchen")}
            >
              Continue as Kitchen (Local)
            </button>
          </div>
        )}

        <p className="login-register">
          <Link to="/">Return to Customer Home</Link>
        </p>
      </section>
    </main>
  );
}
