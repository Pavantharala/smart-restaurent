// SMART CAFE - LOCAL DEVELOPMENT LOGIN
// Temporary access for local development only.

import { Link, useNavigate } from "react-router-dom";
import { useAuth } from "../../context/AuthContext";

export default function LoginPage() {
  const { loginLocal } = useAuth();
  const navigate = useNavigate();

  function handleLocalLogin(role: "admin" | "staff") {
    if (!import.meta.env.DEV) return;

    loginLocal(role);

    navigate(role === "admin" ? "/admin" : "/staff", {
      replace: true,
    });
  }

  if (!import.meta.env.DEV) {
    return (
      <main className="login-page">
        <section className="login-card">
          <h1>Smart Cafe</h1>
          <h2>Login unavailable</h2>
          <p>
            Local development login is disabled outside
            development mode.
          </p>
        </section>
      </main>
    );
  }

  return (
    <main className="login-page">
      <section className="login-card">
        <h1>Smart Cafe</h1>
        <h2>Local Development Access</h2>

        <p>
          Temporary access for testing the existing application.
          No Firebase account is used.
        </p>

        <button
          type="button"
          onClick={() => handleLocalLogin("admin")}
        >
          Continue as Admin
        </button>

        <button
          type="button"
          onClick={() => handleLocalLogin("staff")}
        >
          Continue as Staff
        </button>

        <p>
          <Link to="/">Return to Customer Home</Link>
        </p>

        <p className="login-error" role="note">
          Development only. Do not deploy this access method.
        </p>
      </section>
    </main>
  );
}