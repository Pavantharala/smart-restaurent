
/*
=========================================================
SMART CAFE - CUSTOMER LOGIN PAGE
=========================================================

PURPOSE:
1. Allow existing users to log in with email and password.
2. Authenticate users using Firebase.
3. Display helpful error messages.
4. Provide a link to the registration page.

NOTE:
Role-based access control will be added in later steps.
*/

import { useState, type FormEvent } from "react";
import { signInWithEmailAndPassword } from "firebase/auth";
import { Link, useNavigate } from "react-router-dom";

import { auth } from "../../firebase";

export default function LoginPage() {
  // Store the email and password entered by the user.
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");

  // Track the login process and any errors.
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const navigate = useNavigate();

  async function handleLogin(event: FormEvent<HTMLFormElement>) {
    // Prevent the browser from reloading the page.
    event.preventDefault();

    setError("");
    setLoading(true);

    try {
      // Verify the user's credentials through Firebase.
      await signInWithEmailAndPassword(
        auth,
        email.trim(),
        password,
      );

      // Temporary destination until role-based redirects are added.
      navigate("/");
    } catch (err: unknown) {
      // Convert Firebase errors into readable messages.
      const code =
        typeof err === "object" &&
        err !== null &&
        "code" in err
          ? String(err.code)
          : "";

      if (
        code === "auth/invalid-credential" ||
        code === "auth/user-not-found" ||
        code === "auth/wrong-password"
      ) {
        setError("Invalid email or password. Please try again.");
      } else if (code === "auth/too-many-requests") {
        setError("Too many attempts. Please try again later.");
      } else if (code === "auth/network-request-failed") {
        setError("Network error. Check your internet connection.");
      } else {
        setError("Login failed. Please try again.");
      }
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="login-page">
      <section className="login-card">
        <h1>Smart Cafe</h1>
        <h2>Welcome Back</h2>

        <p>Sign in to continue to your account.</p>

        <form onSubmit={handleLogin}>
          <div className="form-group">
            <label htmlFor="login-email">
              Email Address
            </label>

            <input
              id="login-email"
              type="email"
              autoComplete="email"
              placeholder="Enter your email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              required
            />
          </div>

          <div className="form-group">
            <label htmlFor="login-password">
              Password
            </label>

            <input
              id="login-password"
              type="password"
              autoComplete="current-password"
              placeholder="Enter your password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              required
            />
          </div>

          {error && (
            <p className="login-error" role="alert">
              {error}
            </p>
          )}

          <button type="submit" disabled={loading}>
            {loading ? "Signing in..." : "Sign In"}
          </button>
        </form>

        <p className="login-register">
          Don't have an account?{" "}
          <Link to="/register">Create an account</Link>
        </p>
      </section>
    </main>
  );
}
